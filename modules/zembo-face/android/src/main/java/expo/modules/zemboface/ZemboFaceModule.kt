package expo.modules.zemboface

import android.os.SystemClock
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.face.FaceDetection
import com.google.mlkit.vision.face.FaceDetectorOptions
import com.google.mlkit.vision.face.FaceLandmark
import com.oney.WebRTCModule.videoEffects.ProcessorProvider
import com.oney.WebRTCModule.videoEffects.VideoFrameProcessor
import com.oney.WebRTCModule.videoEffects.VideoFrameProcessorFactoryInterface
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import livekit.org.webrtc.SurfaceTextureHelper
import livekit.org.webrtc.VideoFrame
import java.util.concurrent.atomic.AtomicBoolean

// Suivi du visage du micro Zembo (Mic d'Or Thérapie).
// S'inscrit auprès de la caméra du live (LiveKit) sous le nom « zemboFace » : quand l'app active cet effet
// sur sa caméra, chaque image passe ici. On ne modifie pas l'image ; environ 10 fois par seconde, on en fait
// une petite copie et ML Kit (Google) y cherche le visage. On envoie à l'app la bouche, le nez, le menton
// et la taille du visage, entre 0 et 1, dans l'image remise droite (non miroir), origine en haut à gauche.

class ZemboFaceModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("ZemboFace")
    Events("onFace")

    OnCreate {
      ProcessorProvider.addProcessor(
        "zemboFace",
        object : VideoFrameProcessorFactoryInterface {
          override fun build(): VideoFrameProcessor = ZemboFaceProcessor { sendEvent("onFace", it) }
        },
      )
    }

    Function("isReady") { true }

    // partage d'écran : l'autorisation est déclarée par plugins/withZemboEcran.js
    Function("canShareScreen") { true }
  }
}

class ZemboFaceProcessor(private val emit: (Map<String, Any>) -> Unit) : VideoFrameProcessor {
  private val detector =
    FaceDetection.getClient(
      FaceDetectorOptions.Builder()
        .setPerformanceMode(FaceDetectorOptions.PERFORMANCE_MODE_FAST)
        .setLandmarkMode(FaceDetectorOptions.LANDMARK_MODE_ALL)
        .setContourMode(FaceDetectorOptions.CONTOUR_MODE_NONE)
        .setMinFaceSize(0.12f)
        .build(),
    )
  private val busy = AtomicBoolean(false)
  @Volatile private var lastRun = 0L
  @Volatile private var lastSeen = false

  override fun process(frame: VideoFrame, textureHelper: SurfaceTextureHelper): VideoFrame {
    val now = SystemClock.elapsedRealtime()
    if (now - lastRun >= 100 && busy.compareAndSet(false, true)) {
      lastRun = now
      try {
        analyse(frame)
      } catch (e: Throwable) {
        busy.set(false)
      }
    }
    // la caméra relâche l'image après nous : on la garde une fois de plus puisqu'on la rend telle quelle
    frame.retain()
    return frame
  }

  private fun analyse(frame: VideoFrame) {
    val buffer = frame.buffer
    val w = buffer.width
    val h = buffer.height
    // petite copie (320 px de côté) pour aller vite et ménager la batterie
    val scale = 320f / maxOf(w, h)
    val sw = ((w * scale).toInt() / 2) * 2
    val sh = ((h * scale).toInt() / 2) * 2
    val small = buffer.cropAndScale(0, 0, w, h, sw, sh)
    val i420 = small.toI420()
    small.release()
    if (i420 == null) {
      busy.set(false)
      return
    }
    val nv21 = toNv21(i420, sw, sh)
    i420.release()
    val rotation = frame.rotation
    val uprightW = if (rotation == 90 || rotation == 270) sh else sw
    val uprightH = if (rotation == 90 || rotation == 270) sw else sh
    val image = InputImage.fromByteArray(nv21, sw, sh, rotation, InputImage.IMAGE_FORMAT_NV21)
    detector
      .process(image)
      .addOnSuccessListener { faces ->
        val face = faces.maxByOrNull { it.boundingBox.width() }
        if (face == null) {
          if (lastSeen) {
            lastSeen = false
            emit(mapOf("face" to false))
          }
          return@addOnSuccessListener
        }
        lastSeen = true
        val box = face.boundingBox
        val fw = uprightW.toDouble()
        val fh = uprightH.toDouble()
        val mouth = face.getLandmark(FaceLandmark.MOUTH_BOTTOM)?.position
        val left = face.getLandmark(FaceLandmark.MOUTH_LEFT)?.position
        val right = face.getLandmark(FaceLandmark.MOUTH_RIGHT)?.position
        val nose = face.getLandmark(FaceLandmark.NOSE_BASE)?.position
        val mouthX = if (left != null && right != null) (left.x + right.x) / 2.0 else box.exactCenterX().toDouble()
        val mouthY = mouth?.y?.toDouble() ?: (box.top + box.height() * 0.78)
        val noseY = nose?.y?.toDouble() ?: (box.top + box.height() * 0.55)
        emit(
          mapOf(
            "face" to true,
            "mouthX" to mouthX / fw,
            "mouthY" to mouthY / fh,
            "noseY" to noseY / fh,
            "chinY" to box.bottom / fh,
            "faceW" to box.width() / fw,
            "faceH" to box.height() / fh,
            "aspect" to fw / maxOf(1.0, fh),
            "roll" to face.headEulerAngleZ.toDouble(),
          ),
        )
      }
      .addOnCompleteListener { busy.set(false) }
  }

  /** Image I420 (trois plans) → NV21 (ce que lit ML Kit) */
  private fun toNv21(i420: VideoFrame.I420Buffer, w: Int, h: Int): ByteArray {
    val out = ByteArray(w * h * 3 / 2)
    val y = i420.dataY
    val u = i420.dataU
    val v = i420.dataV
    var o = 0
    for (row in 0 until h) {
      y.position(row * i420.strideY)
      y.get(out, o, w)
      o += w
    }
    val cw = w / 2
    val ch = h / 2
    for (row in 0 until ch) {
      for (col in 0 until cw) {
        out[o++] = v.get(row * i420.strideV + col)
        out[o++] = u.get(row * i420.strideU + col)
      }
    }
    return out
  }
}
