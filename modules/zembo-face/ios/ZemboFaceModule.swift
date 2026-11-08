import ExpoModulesCore
import Vision
import CoreVideo
import LiveKitWebRTC
import livekit_react_native_webrtc

// Suivi du visage du micro Zembo (Mic d'Or Thérapie).
// S'inscrit auprès de la caméra du live (LiveKit) sous le nom « zemboFace » : quand l'app active cet effet
// sur sa caméra, chaque image passe ici. On ne modifie pas l'image ; environ 10 fois par seconde, on cherche
// le visage avec Vision (intégré à l'iPhone) et on envoie à l'app la bouche, le nez, le menton et la taille du visage.
// Coordonnées entre 0 et 1, dans l'image remise droite (non miroir), origine en haut à gauche.

public class ZemboFaceModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ZemboFace")
    Events("onFace")

    OnCreate {
      let processor = ZemboFaceProcessor { [weak self] info in
        self?.sendEvent("onFace", info)
      }
      ProcessorProvider.addProcessor(processor, forName: "zemboFace")
    }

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
