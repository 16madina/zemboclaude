import AVFoundation
import CoreImage
import CoreImage.CIFilterBuiltins
import CoreVideo
import Vision

// Beauté et arrière-plan du live : l'image de la caméra est retouchée sur l'iPhone, avant d'être envoyée.
// - Beauté : adoucit le grain de la peau (toutes les carnations), garde les yeux, les cheveux et les contours nets,
//   et ne change pas la couleur de la peau ;
// - Arrière-plan : la personne est détourée (Vision), le décor derrière elle est flouté ou remplacé ;
// - Écran vert : derrière elle, une photo ou une vidéo de sa galerie, et elle choisit sa taille et sa place.

struct ZemboLookSettings {
  enum Background {
    case none
    case blur(Double)
    case image(CIImage)
    case video(ZemboVideoLoop)
  }
  /** 0 (rien) à 1 */
  var beauty: Double = 0
  var background: Background = .none
  /** taille de la personne (1 : plein cadre) et place de gauche (0) à droite (1), posée en bas de l'image */
  var scale: Double = 1
  var x: Double = 0.5
  /** caméra arrière : s'il n'y a personne dans l'image, on montre ce qu'elle filme au lieu du décor seul */
  var openWhenEmpty = false
  /** caméra avant devant un décor : la personne se voit comme dans un miroir, et son décor reste à l'endroit */
  var flip = false
  var isPlain: Bool {
    if case .none = background { return beauty <= 0.01 }
    return false
  }
}

final class ZemboLookRenderer {
  private let context = CIContext(options: [.cacheIntermediates: false, .workingColorSpace: CGColorSpace(name: CGColorSpace.sRGB) as Any])
  private let person = VNGeneratePersonSegmentationRequest()
  // la même suite d'images pour Vision : il suit la personne au lieu de la redécouvrir à chaque image
  private var sequence = VNSequenceRequestHandler()
  // le détourage de l'image d'avant (deux tampons à tour de rôle)
  private var memory: [CVPixelBuffer] = []
  private var turn = 0
  private var known = false
  private var lastSeen: CFTimeInterval = 0
  // images de suite sans personne ; et détourage une image sur deux si le téléphone ne suit pas
  private var empty = 0
  private var slow = false
  private var cost = 0.0
  private var frame = 0
  // hors de Zembo (mini lecteur), l'iPhone interdit la puce graphique : petite image, calculée par le processeur
  private lazy var quiet = CIContext(options: [.useSoftwareRenderer: true, .cacheIntermediates: false, .workingColorSpace: CGColorSpace(name: CGColorSpace.sRGB) as Any])
  private var away = false
  private var made: (CVPixelBuffer, CFTimeInterval)?
  private var canvas: CIContext { away ? quiet : context }
  private var pool: CVPixelBufferPool?
  private var poolSize = (0, 0)

  // peau : un peu plus de rouge que de bleu, par rapport à la luminosité (marche des peaux très claires aux très foncées) ;
  // petits écarts avec l'image floue = grain, lissés ; grands écarts = contours, gardés
  private static let skin = CIColorKernel(source: """
  kernel vec4 zemboSkin(__sample o, __sample b, float amount) {
    vec3 d = o.rgb - b.rgb;
    float edge = smoothstep(0.045, 0.14, max(max(abs(d.r), abs(d.g)), abs(d.b)));
    float hi = max(b.r, max(b.g, b.b));
    float warm = (b.r - b.b) / (hi + 0.04);
    float skin = smoothstep(0.08, 0.2, warm) * (1.0 - smoothstep(0.62, 0.8, warm)) * smoothstep(0.05, 0.12, hi) * step(b.b, b.g + 0.03);
    vec3 soft = b.rgb + d * mix(0.25, 1.0, edge);
    return vec4(mix(o.rgb, soft, skin * amount), o.a);
  }
  """)

  init() {
    person.qualityLevel = .balanced
    person.outputPixelFormat = kCVPixelFormatType_OneComponent8
  }

  /** `orientation` : comment remettre l'image droite. Rend une image de la même taille, dans le même sens que l'entrée */
  /** (hors de Zembo, `away` : une image plus petite, dix fois par seconde au plus) */
  func render(_ input: CVPixelBuffer, orientation: CGImagePropertyOrientation, settings: ZemboLookSettings, away: Bool = false) -> CVPixelBuffer? {
    if away != self.away {
      self.away = away
      made = nil
      known = false
      slow = false
      cost = 0
      useGraphics(!away)
    }
    guard away else { return draw(input, orientation, settings) }
    let now = CACurrentMediaTime()
    if let made, now - made.1 < 0.095 { return made.0 }
    guard let next = draw(input, orientation, settings) else { return made?.0 }
    made = (next, now)
    return next
  }

  /** La silhouette : choisie par l'iPhone, ou sans la puce graphique quand elle est interdite */
  private func useGraphics(_ yes: Bool) {
    sequence = VNSequenceRequestHandler()
    guard #available(iOS 17.0, macOS 14.0, *) else { return person.usesCPUOnly = !yes }
    for (stage, devices) in (try? person.supportedComputeStageDevices) ?? [:] {
      if yes { person.setComputeDevice(nil, for: stage); continue }
      let calm = devices.first { if case .neuralEngine = $0 { return true } else { return false } } ?? devices.first { if case .cpu = $0 { return true } else { return false } }
      person.setComputeDevice(calm, for: stage)
    }
  }

  private func draw(_ input: CVPixelBuffer, _ orientation: CGImagePropertyOrientation, _ settings: ZemboLookSettings) -> CVPixelBuffer? {
    var source = CIImage(cvPixelBuffer: input)
    if away {
      let (w, h) = outSize(input)
      source = source.transformed(by: CGAffineTransform(scaleX: CGFloat(w) / source.extent.width, y: CGFloat(h) / source.extent.height)).cropped(to: CGRect(x: 0, y: 0, width: w, height: h))
    }
    var image = source.oriented(orientation)
    image = image.transformed(by: CGAffineTransform(translationX: -image.extent.minX, y: -image.extent.minY))
    let size = image.extent
    let short = min(size.width, size.height)

    if settings.beauty > 0.01, let kernel = Self.skin {
      let blur = image.clampedToExtent().applyingGaussianBlur(sigma: short * 0.0075).cropped(to: size)
      image = kernel.apply(extent: size, arguments: [image, blur, Float(min(1, settings.beauty))]) ?? image
    }

    var behind: CIImage?
    switch settings.background {
    case .none: break
    case .blur(let force): behind = image.clampedToExtent().applyingGaussianBlur(sigma: short * (0.012 + 0.035 * force)).cropped(to: size)
    case .image(let picture): behind = Self.fill(picture, size)
    case .video(let loop): behind = loop.image(still: away).map { Self.fill($0, size) } ?? CIImage(color: .black).cropped(to: size)
    }
    if let behind {
      // pas encore de silhouette : le décor seul, jamais la pièce derrière la personne
      guard var mask = mask(input, orientation, size) else { return finish(behind, orientation, input) }
      if settings.openWhenEmpty, empty > 8 { return finish(image, orientation, input) }
      if settings.flip {
        let turn = CGAffineTransform(scaleX: -1, y: 1).concatenating(CGAffineTransform(translationX: size.width, y: 0))
        image = image.transformed(by: turn)
        mask = mask.transformed(by: turn)
      }
      if settings.scale < 0.99 {
        let k = CGFloat(settings.scale)
        let move = CGAffineTransform(scaleX: k, y: k).concatenating(CGAffineTransform(translationX: size.width * (1 - k) * CGFloat(settings.x), y: 0))
        image = image.transformed(by: move).composited(over: CIImage(color: .clear).cropped(to: size))
        mask = mask.transformed(by: move).composited(over: CIImage(color: .black).cropped(to: size))
      }
      let blend = CIFilter.blendWithMask()
      blend.inputImage = image
      blend.backgroundImage = behind
      blend.maskImage = mask
      image = blend.outputImage?.cropped(to: size) ?? image
    }

    return finish(image, orientation, input)
  }

  /** Remise dans le sens d'origine : le live garde ses réglages de taille et de rotation */
  private func finish(_ image: CIImage, _ orientation: CGImagePropertyOrientation, _ input: CVPixelBuffer) -> CVPixelBuffer? {
    var out = image.oriented(Self.inverse(orientation))
    out = out.transformed(by: CGAffineTransform(translationX: -out.extent.minX, y: -out.extent.minY))
    let (w, h) = outSize(input)
    guard let buffer = newBuffer(w, h) else { return nil }
    canvas.render(out, to: buffer, bounds: CGRect(x: 0, y: 0, width: w, height: h), colorSpace: CGColorSpace(name: CGColorSpace.sRGB))
    return buffer
  }

  /** La taille de l'image rendue : celle de la caméra, ou environ 360 de large hors de Zembo */
  private func outSize(_ input: CVPixelBuffer) -> (Int, Int) {
    let w = CVPixelBufferGetWidth(input), h = CVPixelBufferGetHeight(input)
    guard away else { return (w, h) }
    let k = min(1, 360 / Double(min(w, h)))
    return (Int(Double(w) * k) / 2 * 2, Int(Double(h) * k) / 2 * 2)
  }

  // mélange avec l'image d'avant : un trou d'une seule image (un flash) ne se voit plus
  private static let steady = CIColorKernel(source: """
  kernel vec4 zemboSteady(__sample now, __sample before, float keep) {
    float m = mix(now.r, before.r, keep);
    return vec4(m, m, m, 1.0);
  }
  """)
  // oui ou non : la personne est pleine, le décor est vide ; seul le bord reste doux. Sans ça, les endroits où Vision
  // hésite (habits sombres, ombres) laissent voir le décor à travers la personne : un voile
  private static let firm = CIColorKernel(source: """
  kernel vec4 zemboFirm(__sample m) {
    float v = smoothstep(0.36, 0.66, m.r);
    return vec4(v, v, v, 1.0);
  }
  """)

  private func mask(_ input: CVPixelBuffer, _ orientation: CGImagePropertyOrientation, _ size: CGRect) -> CIImage? {
    let now = CACurrentMediaTime()
    // reprise après une pause (caméra coupée, retournée) : on oublie l'ancienne silhouette
    if now - lastSeen > 0.5 {
      known = false
      sequence = VNSequenceRequestHandler()
    }
    lastSeen = now
    frame += 1
    if slow, known, frame % 2 == 0 { return shape(size) }
    defer {
      cost = cost * 0.9 + (CACurrentMediaTime() - now) * 0.1
      slow = cost > (slow ? 0.018 : 0.028)
    }
    if (try? sequence.perform([person], on: input, orientation: orientation)) != nil, let found = person.results?.first?.pixelBuffer {
      remember(found)
    }
    return shape(size)
  }

  private func shape(_ size: CGRect) -> CIImage? {
    guard known, memory.count == 2 else { return nil }
    let raw = CIImage(cvPixelBuffer: memory[turn], options: [.colorSpace: NSNull()])
    // petits trous dans le corps rebouchés
    let closed = raw.clampedToExtent()
      .applyingFilter("CIMorphologyMaximum", parameters: [kCIInputRadiusKey: 3])
      .applyingFilter("CIMorphologyMinimum", parameters: [kCIInputRadiusKey: 3])
      .cropped(to: raw.extent)
    let firm = Self.firm?.apply(extent: raw.extent, arguments: [closed]) ?? closed
    let scaled = firm.transformed(by: CGAffineTransform(scaleX: size.width / raw.extent.width, y: size.height / raw.extent.height))
    return scaled.clampedToExtent().applyingGaussianBlur(sigma: min(size.width, size.height) * 0.0022).cropped(to: size)
  }

  /** Part de l'image occupée par une personne (quelques points suffisent) */
  private static func covers(_ mask: CVPixelBuffer) -> Double {
    CVPixelBufferLockBaseAddress(mask, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(mask, .readOnly) }
    guard let base = CVPixelBufferGetBaseAddress(mask)?.assumingMemoryBound(to: UInt8.self) else { return 1 }
    let w = CVPixelBufferGetWidth(mask), h = CVPixelBufferGetHeight(mask), row = CVPixelBufferGetBytesPerRow(mask)
    var on = 0, all = 0
    for y in stride(from: 0, to: h, by: 8) {
      for x in stride(from: 0, to: w, by: 8) {
        all += 1
        if base[y * row + x] > 128 { on += 1 }
      }
    }
    return Double(on) / Double(max(1, all))
  }

  private func remember(_ found: CVPixelBuffer) {
    let w = CVPixelBufferGetWidth(found), h = CVPixelBufferGetHeight(found)
    if memory.count != 2 || CVPixelBufferGetWidth(memory[0]) != w || CVPixelBufferGetHeight(memory[0]) != h {
      memory = (0..<2).compactMap { _ in
        var b: CVPixelBuffer?
        CVPixelBufferCreate(nil, w, h, kCVPixelFormatType_OneComponent8, [kCVPixelBufferIOSurfacePropertiesKey as String: [:] as [String: Any]] as CFDictionary, &b)
        return b
      }
      known = false
    }
    guard memory.count == 2 else { return }
    empty = Self.covers(found) < 0.012 ? empty + 1 : 0
    let fresh = CIImage(cvPixelBuffer: found, options: [.colorSpace: NSNull()])
    var next = fresh
    if known, let mixed = Self.steady?.apply(extent: fresh.extent, arguments: [fresh, CIImage(cvPixelBuffer: memory[turn], options: [.colorSpace: NSNull()]), Float(0.4)]) { next = mixed }
    let to = 1 - turn
    canvas.render(next, to: memory[to], bounds: fresh.extent, colorSpace: nil)
    turn = to
    known = true
  }

  /** L'image remplit tout le cadre, centrée, sans être déformée */
  private static func fill(_ picture: CIImage, _ size: CGRect) -> CIImage {
    let k = max(size.width / picture.extent.width, size.height / picture.extent.height)
    let big = picture.transformed(by: CGAffineTransform(scaleX: k, y: k))
    return big
      .transformed(by: CGAffineTransform(translationX: size.midX - big.extent.midX, y: size.midY - big.extent.midY))
      .cropped(to: size)
  }

  private static func inverse(_ o: CGImagePropertyOrientation) -> CGImagePropertyOrientation {
    switch o {
    case .left: return .right
    case .right: return .left
    default: return o
    }
  }

  private func newBuffer(_ w: Int, _ h: Int) -> CVPixelBuffer? {
    if pool == nil || poolSize != (w, h) {
      let attributes: [String: Any] = [
        kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarFullRange,
        kCVPixelBufferWidthKey as String: w,
        kCVPixelBufferHeightKey as String: h,
        kCVPixelBufferIOSurfacePropertiesKey as String: [:] as [String: Any],
      ]
      pool = nil
      CVPixelBufferPoolCreate(nil, nil, attributes as CFDictionary, &pool)
      poolSize = (w, h)
    }
    guard let pool else { return nil }
    var buffer: CVPixelBuffer?
    CVPixelBufferPoolCreatePixelBuffer(nil, pool, &buffer)
    return buffer
  }
}

/// Une vidéo de la galerie qui tourne en boucle derrière la personne, sans son
final class ZemboVideoLoop {
  private let player = AVQueuePlayer()
  private var looper: AVPlayerLooper?
  private let output = AVPlayerItemVideoOutput(pixelBufferAttributes: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarFullRange])
  private var current: AVPlayerItem?
  private var upright: CGAffineTransform = .identity
  private var last: CIImage?

  /** Nul si le fichier n'est pas une vidéo lisible. Seule l'image est gardée : le micro du live n'est pas dérangé */
  init?(url: URL) async {
    let asset = AVURLAsset(url: url)
    guard let track = try? await asset.loadTracks(withMediaType: .video).first,
          let range = try? await track.load(.timeRange),
          let turn = try? await track.load(.preferredTransform),
          range.duration.seconds > 0.1
    else { return nil }
    let silent = AVMutableComposition()
    guard let picture = silent.addMutableTrack(withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid),
          (try? picture.insertTimeRange(range, of: track, at: .zero)) != nil
    else { return nil }
    upright = turn
    player.isMuted = true
    player.preventsDisplaySleepDuringVideoPlayback = false
    let item = await MainActor.run { AVPlayerItem(asset: silent) }
    looper = AVPlayerLooper(player: player, templateItem: item)
    player.play()
  }
  deinit {
    looper?.disableLooping()
    player.pause()
  }

  /** L'image de la vidéo en ce moment, remise droite */
  func image(still: Bool = false) -> CIImage? {
    // hors de Zembo, l'iPhone arrête la vidéo : on garde sa dernière image, et elle repart au retour
    if still { return last }
    if player.rate == 0 { player.play() }
    // la boucle passe d'un exemplaire de la vidéo à l'autre : la sortie suit celui qui joue
    if let item = player.currentItem, item !== current {
      current?.remove(output)
      item.add(output)
      current = item
    }
    let time = output.itemTime(forHostTime: CACurrentMediaTime())
    if output.hasNewPixelBuffer(forItemTime: time), let buffer = output.copyPixelBuffer(forItemTime: time, itemTimeForDisplay: nil) {
      var picture = CIImage(cvPixelBuffer: buffer)
      if !upright.isIdentity {
        // AVFoundation compte l'axe vertical vers le bas, Core Image vers le haut
        let flip = CGAffineTransform(scaleX: 1, y: -1)
        picture = picture.transformed(by: flip.concatenating(upright).concatenating(flip))
        picture = picture.transformed(by: CGAffineTransform(translationX: -picture.extent.minX, y: -picture.extent.minY))
      }
      last = picture
    }
    return last
  }
}
