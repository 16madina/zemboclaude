import CoreImage
import ReplayKit

// Partage d'écran des lives Zembo. L'iPhone nous donne les images de l'écran ; on les réduit et on les envoie à
// l'app Zembo par un canal privé entre elle et nous (aucune image n'est enregistrée ni envoyée ailleurs).

private let group = "group.com.zembo.app"
private let started = "com.zembo.app.ecran.debut"
private let stopped = "com.zembo.app.ecran.fin"

final class SampleHandler: RPBroadcastSampleHandler {
  private let queue = DispatchQueue(label: "zembo.ecran", qos: .userInitiated)
  private let pipe = ScreenPipe(path: FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)?.appendingPathComponent("rtc_SSFD").path)
  private let context = CIContext(options: [.cacheIntermediates: false])
  private var busy = false
  private var last: CFTimeInterval = 0
  private var begin: CFTimeInterval = 0
  private var wasOpen = false
  private var over = false

  override func broadcastStarted(withSetupInfo setupInfo: [String: NSObject]?) {
    begin = CACurrentMediaTime()
    tell(started)
  }
  override func broadcastFinished() {
    tell(stopped)
    pipe.close()
  }

  override func processSampleBuffer(_ sample: CMSampleBuffer, with type: RPSampleBufferType) {
    let now = CACurrentMediaTime()
    // 12 images par seconde : fluide pour montrer un écran, et léger (l'extension n'a droit qu'à 50 Mo)
    guard type == .video, !busy, !over, now - last >= 1.0 / 12, let image = CMSampleBufferGetImageBuffer(sample) else { return }
    last = now
    busy = true
    let orientation = (CMGetAttachment(sample, key: RPVideoSampleOrientationKey as CFString, attachmentModeOut: nil) as? NSNumber)?.uint32Value ?? 1
    queue.async { [weak self] in
      guard let self else { return }
      defer { self.busy = false }
      autoreleasepool { self.push(image, orientation) }
    }
  }

  private func push(_ image: CVPixelBuffer, _ orientation: UInt32) {
    guard pipe.open() else {
      // l'app Zembo n'écoute pas (live terminé, ou app fermée) : après 12 secondes, on s'arrête
      if wasOpen || CACurrentMediaTime() - begin > 12 { finish() }
      return
    }
    wasOpen = true
    let source = CIImage(cvPixelBuffer: image)
    let scale = min(1, 1280 / max(source.extent.width, source.extent.height))
    let w = Int(source.extent.width * scale) / 2 * 2
    let h = Int(source.extent.height * scale) / 2 * 2
    let small = source.transformed(by: CGAffineTransform(scaleX: scale, y: scale)).cropped(to: CGRect(x: 0, y: 0, width: w, height: h))
    guard let space = CGColorSpace(name: CGColorSpace.sRGB),
          var body = context.jpegRepresentation(of: small, colorSpace: space, options: [CIImageRepresentationOption(rawValue: kCGImageDestinationLossyCompressionQuality as String): 0.65])
    else { return }
    // l'app lit par morceaux de 10 Ko : un message plus court que ça se mélangerait au suivant
    if body.count < 10 * 1024 { body.append(Data(count: 10 * 1024 - body.count)) }
    let head = "HTTP/1.1 200 OK\r\nContent-Length: \(body.count)\r\nBuffer-Width: \(w)\r\nBuffer-Height: \(h)\r\nBuffer-Orientation: \(orientation)\r\n\r\n"
    if !pipe.send(Data(head.utf8) + body) { finish() }
  }

  private func finish() {
    guard !over else { return }
    over = true
    pipe.close()
    finishBroadcastWithError(NSError(domain: "Zembo", code: 0, userInfo: [NSLocalizedDescriptionKey: wasOpen ? "Le partage d’écran est terminé." : "Ouvre d’abord ton live dans Zembo, puis partage ton écran."]))
  }
  private func tell(_ name: String) {
    CFNotificationCenterPostNotification(CFNotificationCenterGetDarwinNotifyCenter(), CFNotificationName(name as CFString), nil, nil, true)
  }
}

/// Le canal privé vers l'app (un fichier partagé entre les deux, que personne d'autre ne peut lire)
final class ScreenPipe {
  private let path: String?
  private var fd: Int32 = -1
  init(path: String?) { self.path = path }

  func open() -> Bool {
    if fd >= 0 { return true }
    guard let path else { return false }
    var address = sockaddr_un()
    address.sun_family = sa_family_t(AF_UNIX)
    let bytes = Array(path.utf8)
    guard bytes.count < MemoryLayout.size(ofValue: address.sun_path) else { return false }
    withUnsafeMutableBytes(of: &address.sun_path) { $0.copyBytes(from: bytes) }
    let s = socket(AF_UNIX, SOCK_STREAM, 0)
    guard s >= 0 else { return false }
    var one: Int32 = 1
    setsockopt(s, SOL_SOCKET, SO_NOSIGPIPE, &one, socklen_t(MemoryLayout<Int32>.size))
    var wait = timeval(tv_sec: 3, tv_usec: 0)
    setsockopt(s, SOL_SOCKET, SO_SNDTIMEO, &wait, socklen_t(MemoryLayout<timeval>.size))
    let ok = withUnsafePointer(to: &address) {
      $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { connect(s, $0, socklen_t(MemoryLayout<sockaddr_un>.size)) }
    }
    guard ok == 0 else {
      Darwin.close(s)
      return false
    }
    fd = s
    return true
  }
  /** Tout envoyer ; faux si l'app n'écoute plus */
  func send(_ data: Data) -> Bool {
    data.withUnsafeBytes { raw in
      var sent = 0
      while sent < raw.count {
        let n = Darwin.send(fd, raw.baseAddress!.advanced(by: sent), raw.count - sent, 0)
        if n <= 0 { return false }
        sent += n
      }
      return true
    }
  }
  func close() {
    if fd >= 0 { Darwin.close(fd) }
    fd = -1
  }
}
