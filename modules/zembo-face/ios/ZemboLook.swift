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
  var isPlain: Bool {
    if case .none = background { return beauty <= 0.01 }
    return false
  }
}

final class ZemboLookRenderer {
  private let context = CIContext(options: [.cacheIntermediates: false, .workingColorSpace: CGColorSpace(name: CGColorSpace.sRGB) as Any])
  private let person = VNGeneratePersonSegmentationRequest()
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
  func render(_ input: CVPixelBuffer, orientation: CGImagePropertyOrientation, settings: ZemboLookSettings) -> CVPixelBuffer? {
    let source = CIImage(cvPixelBuffer: input)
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
    case .video(let loop): behind = loop.image().map { Self.fill($0, size) } ?? CIImage(color: .black).cropped(to: size)
    }
    if let behind, var mask = mask(input, orientation, size) {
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

    // remise dans le sens d'origine : le live garde ses réglages de taille et de rotation
    var out = image.oriented(Self.inverse(orientation))
    out = out.transformed(by: CGAffineTransform(translationX: -out.extent.minX, y: -out.extent.minY))
    guard let buffer = newBuffer(CVPixelBufferGetWidth(input), CVPixelBufferGetHeight(input)) else { return nil }
    context.render(out, to: buffer, bounds: CGRect(x: 0, y: 0, width: CVPixelBufferGetWidth(input), height: CVPixelBufferGetHeight(input)), colorSpace: CGColorSpace(name: CGColorSpace.sRGB))
    return buffer
  }

  private func mask(_ input: CVPixelBuffer, _ orientation: CGImagePropertyOrientation, _ size: CGRect) -> CIImage? {
    let handler = VNImageRequestHandler(cvPixelBuffer: input, orientation: orientation, options: [:])
    guard (try? handler.perform([person])) != nil, let result = person.results?.first else { return nil }
    let mask = CIImage(cvPixelBuffer: result.pixelBuffer)
    let scaled = mask.transformed(by: CGAffineTransform(scaleX: size.width / mask.extent.width, y: size.height / mask.extent.height))
    // bord un peu adouci, pour ne pas voir la découpe
    let soft = scaled.clampedToExtent().applyingGaussianBlur(sigma: min(size.width, size.height) * 0.0025).cropped(to: size)
    // et resserré d'un cheveu : sinon un liseré de l'ancien décor reste autour de la personne
    return soft.applyingFilter("CIColorMatrix", parameters: [
      "inputRVector": CIVector(x: 1.5, y: 0, z: 0, w: 0),
      "inputGVector": CIVector(x: 1.5, y: 0, z: 0, w: 0),
      "inputBVector": CIVector(x: 1.5, y: 0, z: 0, w: 0),
      "inputBiasVector": CIVector(x: -0.5, y: -0.5, z: -0.5, w: 0),
    ]).applyingFilter("CIColorClamp")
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
  func image() -> CIImage? {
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
