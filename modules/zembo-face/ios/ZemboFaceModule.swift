import ExpoModulesCore
import Vision
import CoreVideo
import LiveKitWebRTC
import AVKit
import ReplayKit
import UIKit
import livekit_react_native_webrtc

// Suivi du visage du micro Zembo (Mic d'Or Thérapie).
// S'inscrit auprès de la caméra du live (LiveKit) sous le nom « zemboFace » : quand l'app active cet effet
// sur sa caméra, chaque image passe ici. On ne modifie pas l'image ; environ 10 fois par seconde, on cherche
// le visage avec Vision (intégré à l'iPhone) et on envoie à l'app la bouche, le nez, le menton et la taille du visage.
// Coordonnées entre 0 et 1, dans l'image remise droite (non miroir), origine en haut à gauche.

public class ZemboFaceModule: Module {
  private var screen: ZemboScreenWatcher?
  private var camera: ZemboCameraWatcher?

  public func definition() -> ModuleDefinition {
    Name("ZemboFace")
    Events("onFace", "onScreen", "onCamera")

    OnCreate {
      let processor = ZemboFaceProcessor { [weak self] info in
        self?.sendEvent("onFace", info)
      }
      ProcessorProvider.addProcessor(processor, forName: "zemboFace")
      ProcessorProvider.addProcessor(ZemboLookProcessor.shared, forName: "zemboLook")
      self.screen = ZemboScreenWatcher { [weak self] on in
        self?.sendEvent("onScreen", ["on": on])
      }
      self.camera = ZemboCameraWatcher { [weak self] on in
        self?.sendEvent("onCamera", ["on": on])
      }
    }

    // beauté (0 à 1) et arrière-plan (rien, flou, ou une image du téléphone)
    AsyncFunction("setLook") { (look: ZemboLookOptions) async -> Bool in
      return await ZemboLookProcessor.shared.set(look)
    }

    /// Le partage d'écran est installé dans cette version de l'app
    Function("canShareScreen") { () -> Bool in
      return Bundle.main.object(forInfoDictionaryKey: "RTCScreenSharingExtension") != nil
    }
    /// Ouvre la fenêtre de l'iPhone qui démarre (ou arrête) la diffusion de l'écran
    AsyncFunction("showScreenPicker") { () -> Bool in
      return ZemboScreenPicker.show()
    }.runOnQueue(.main)

    /// Hors de Zembo, ma caméra reste ouverte dans un mini lecteur posé sur l'écran
    Function("canFloat") { () -> Bool in
      guard #available(iOS 18.0, *) else { return false }
      return Bundle.main.object(forInfoDictionaryKey: "io.livekit.reactnative.expo.ENABLE_MULTITASKING_CAMERA_ACCESS") as? Bool == true && AVPictureInPictureController.isPictureInPictureSupported()
    }
    /// Le mini lecteur en miroir (caméra avant). Faux s'il n'est pas encore prêt
    AsyncFunction("mirrorFloat") { (on: Bool) -> Bool in
      return ZemboFloat.mirror(on)
    }.runOnQueue(.main)

    Function("isReady") { () -> Bool in
      return true
    }
  }
}

final class ZemboFaceProcessor: NSObject, VideoFrameProcessorDelegate {
  private let queue = DispatchQueue(label: "zembo.face", qos: .userInitiated)
  private let emit: ([String: Any]) -> Void
  private var busy = false
  private var lastRun: CFTimeInterval = 0
  private var lastSeen = false
  private let interval: CFTimeInterval = 0.1

  init(emit: @escaping ([String: Any]) -> Void) {
    self.emit = emit
  }

  func capturer(_ capturer: LKRTCVideoCapturer, didCapture frame: LKRTCVideoFrame) -> LKRTCVideoFrame {
    let now = CACurrentMediaTime()
    guard !busy, now - lastRun >= interval, let buffer = frame.buffer as? LKRTCCVPixelBuffer else { return frame }
    lastRun = now
    busy = true
    let pixelBuffer = buffer.pixelBuffer
    let rotation = frame.rotation.rawValue
    let w = Double(CVPixelBufferGetWidth(pixelBuffer))
    let h = Double(CVPixelBufferGetHeight(pixelBuffer))
    // l'image remise droite : largeur et hauteur échangées si l'iPhone est tourné d'un quart de tour
    let upright = (rotation == 90 || rotation == 270) ? (h, w) : (w, h)
    let orientation: CGImagePropertyOrientation
    switch rotation {
    case 90: orientation = .right
    case 180: orientation = .down
    case 270: orientation = .left
    default: orientation = .up
    }
    queue.async { [weak self] in
      guard let self else { return }
      defer { self.busy = false }
      let request = VNDetectFaceLandmarksRequest()
      let handler = VNImageRequestHandler(cvPixelBuffer: pixelBuffer, orientation: orientation, options: [:])
      do {
        try handler.perform([request])
      } catch {
        return
      }
      // le plus grand visage (la personne au mic)
      guard let face = (request.results ?? []).max(by: { $0.boundingBox.width < $1.boundingBox.width }) else {
        if self.lastSeen {
          self.lastSeen = false
          self.emit(["face": false])
        }
        return
      }
      self.lastSeen = true
      let box = face.boundingBox
      // point d'un repère (dans la boîte du visage, origine en bas) → image entière, origine en haut
      func toImage(_ p: CGPoint) -> CGPoint {
        CGPoint(x: box.minX + p.x * box.width, y: 1 - (box.minY + p.y * box.height))
      }
      let lips = face.landmarks?.outerLips?.normalizedPoints.map(toImage) ?? []
      let nose = face.landmarks?.nose?.normalizedPoints.map(toImage) ?? []
      let contour = face.landmarks?.faceContour?.normalizedPoints.map(toImage) ?? []
      let faceBottom = 1 - box.minY
      let mouthX = lips.isEmpty ? box.midX : lips.map(\.x).reduce(0, +) / Double(lips.count)
      let mouthY = lips.map(\.y).max() ?? (1 - (box.minY + box.height * 0.22))
      let noseY = nose.map(\.y).max() ?? (1 - (box.minY + box.height * 0.45))
      let chinY = contour.map(\.y).max() ?? faceBottom
      self.emit([
        "face": true,
        "mouthX": mouthX,
        "mouthY": mouthY,
        "noseY": noseY,
        "chinY": chinY,
        "faceW": Double(box.width),
        "faceH": Double(box.height),
        "aspect": upright.0 / max(1, upright.1),
        "roll": (face.roll?.doubleValue ?? 0),
      ])
    }
    return frame
  }
}

// ── Beauté et arrière-plan (voir ZemboLook.swift) ──
struct ZemboLookOptions: Record {
  @Field var beauty: Double = 0
  @Field var background: String = "none"
  @Field var blur: Double = 0
  @Field var uri: String = ""
  @Field var scale: Double = 1
  @Field var x: Double = 0.5
  @Field var openWhenEmpty: Bool = false
  @Field var flip: Bool = false
}

final class ZemboLookProcessor: NSObject, VideoFrameProcessorDelegate {
  static let shared = ZemboLookProcessor()
  private let renderer = ZemboLookRenderer()
  private let lock = NSLock()
  private var settings = ZemboLookSettings()
  // la vidéo et la photo déjà ouvertes : changer de taille ou de beauté ne les recharge pas
  private var video: (String, ZemboVideoLoop)?
  private var photo: (String, CIImage)?
  /** Zembo n'est plus à l'écran (la caméra continue dans le mini lecteur) */
  private var away = false

  override init() {
    super.init()
    for (name, gone) in [(UIApplication.didEnterBackgroundNotification, true), (UIApplication.willEnterForegroundNotification, false)] {
      NotificationCenter.default.addObserver(forName: name, object: nil, queue: nil) { [weak self] _ in
        guard let self else { return }
        self.lock.withLock { self.away = gone }
      }
    }
  }

  /** Faux si l'image demandée n'a pas pu être lue (le reste est appliqué) */
  func set(_ o: ZemboLookOptions) async -> Bool {
    var next = ZemboLookSettings(beauty: max(0, min(1, o.beauty)))
    next.scale = max(0.25, min(1, o.scale))
    next.x = max(0, min(1, o.x))
    next.openWhenEmpty = o.openWhenEmpty
    next.flip = o.flip
    var ok = true
    switch o.background {
    case "blur": next.background = .blur(max(0, min(1, o.blur)))
    case "image":
      if photo?.0 != o.uri {
        photo = nil
        if let url = URL(string: o.uri), url.isFileURL, let picture = CIImage(contentsOf: url, options: [.applyOrientationProperty: true]), picture.extent.width > 0 {
          photo = (o.uri, Self.small(picture))
        }
      }
      if let photo { next.background = .image(photo.1) } else { ok = false }
    case "video":
      if video?.0 != o.uri {
        video = nil
        if let url = URL(string: o.uri), url.isFileURL, let loop = await ZemboVideoLoop(url: url) { video = (o.uri, loop) }
      }
      if let video { next.background = .video(video.1) } else { ok = false }
    default: break
    }
    if o.background != "video" { video = nil }
    lock.withLock { settings = next }
    return ok
  }

  /** Une photo de galerie est énorme : ramenée une fois pour toutes à la taille du live */
  private static func small(_ picture: CIImage) -> CIImage {
    let k = min(1, 1400 / max(picture.extent.width, picture.extent.height))
    let scaled = picture.transformed(by: CGAffineTransform(scaleX: k, y: k))
    guard let cg = CIContext().createCGImage(scaled, from: scaled.extent) else { return scaled }
    return CIImage(cgImage: cg)
  }

  func capturer(_ capturer: LKRTCVideoCapturer, didCapture frame: LKRTCVideoFrame) -> LKRTCVideoFrame {
    lock.lock()
    let now = settings
    let away = self.away
    lock.unlock()
    guard !now.isPlain, let buffer = frame.buffer as? LKRTCCVPixelBuffer, !buffer.requiresCropping() else { return frame }
    let orientation: CGImagePropertyOrientation
    switch frame.rotation.rawValue {
    case 90: orientation = .right
    case 180: orientation = .down
    case 270: orientation = .left
    default: orientation = .up
    }
    return autoreleasepool {
      guard let out = renderer.render(buffer.pixelBuffer, orientation: orientation, settings: now, away: away) else { return frame }
      return LKRTCVideoFrame(buffer: LKRTCCVPixelBuffer(pixelBuffer: out), rotation: frame.rotation, timeStampNs: frame.timeStampNs)
    }
  }
}

// ── Partage d'écran ──
// L'iPhone filme l'écran dans une petite extension à part (targets/ZemboEcran). Elle nous prévient quand la
// diffusion commence et finit, et envoie ses images à l'app, qui les met dans le live.
private let screenStarted = "com.zembo.app.ecran.debut"
private let screenStopped = "com.zembo.app.ecran.fin"

final class ZemboScreenWatcher {
  private let tell: (Bool) -> Void
  init(tell: @escaping (Bool) -> Void) {
    self.tell = tell
    let center = CFNotificationCenterGetDarwinNotifyCenter()
    for name in [screenStarted, screenStopped] {
      CFNotificationCenterAddObserver(center, Unmanaged.passUnretained(self).toOpaque(), { _, me, name, _, _ in
        guard let me, let name else { return }
        let watcher = Unmanaged<ZemboScreenWatcher>.fromOpaque(me).takeUnretainedValue()
        watcher.tell((name.rawValue as String) == screenStarted)
      }, name as CFString, nil, .deliverImmediately)
    }
  }
  deinit {
    CFNotificationCenterRemoveEveryObserver(CFNotificationCenterGetDarwinNotifyCenter(), Unmanaged.passUnretained(self).toOpaque())
  }
}

enum ZemboScreenPicker {
  private static var view: RPSystemBroadcastPickerView?
  /** Le bouton officiel d'Apple, invisible, touché à la place de l'hôte */
  static func show() -> Bool {
    guard let id = Bundle.main.object(forInfoDictionaryKey: "RTCScreenSharingExtension") as? String,
          let window = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).flatMap(\.windows).first(where: \.isKeyWindow)
    else { return false }
    view?.removeFromSuperview()
    let picker = RPSystemBroadcastPickerView(frame: CGRect(x: -100, y: -100, width: 44, height: 44))
    picker.preferredExtension = id
    picker.showsMicrophoneButton = false
    window.addSubview(picker)
    view = picker
    guard let button = picker.subviews.compactMap({ $0 as? UIButton }).first else { return false }
    button.sendActions(for: .touchUpInside)
    return true
  }
}

// ── Mini lecteur : pendant un partage d'écran, l'hôte sort de Zembo et garde sa caméra sous les yeux ──
/** Prévient quand l'iPhone coupe la caméra (mini lecteur fermé, autre app qui la prend) et quand elle revient */
final class ZemboCameraWatcher {
  private var watched: [NSObjectProtocol] = []
  init(tell: @escaping (Bool) -> Void) {
    for (name, on) in [(AVCaptureSession.wasInterruptedNotification, false), (AVCaptureSession.interruptionEndedNotification, true)] {
      watched.append(NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { _ in tell(on) })
    }
  }
  deinit {
    watched.forEach(NotificationCenter.default.removeObserver)
  }
}

enum ZemboFloat {
  /** LiveKit ne sait pas retourner l'image de son mini lecteur : on retourne la fenêtre qui la contient */
  static func mirror(_ on: Bool) -> Bool {
    var found = false
    func look(_ view: UIView) {
      if let window = child(child(view, "pipController"), "pipCallViewController") as? UIViewController {
        window.view.layer.sublayerTransform = on ? CATransform3DMakeScale(-1, 1, 1) : CATransform3DIdentity
        found = true
      }
      view.subviews.forEach(look)
    }
    UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows).forEach(look)
    return found
  }
  private static func child(_ object: NSObject?, _ name: String) -> NSObject? {
    guard let object, object.responds(to: NSSelectorFromString(name)) else { return nil }
    return object.value(forKey: name) as? NSObject
  }
}
