package so.orden.Orden

import org.json.JSONObject

internal data class Ticking(val at: String, val space: String, val occurrence: String?) {
  fun into(json: JSONObject) {
    json.put("tick", at)
    json.put("tickSpace", space)
    json.put("tickOccurrence", occurrence)
  }

  companion object {
    val NONE = Ticking("", "", null)
  }
}
