package so.orden.Orden

import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

internal object Presses {
  private fun named(press: JSONObject) = listOf("act", "path", "hash").map { press.optString(it) }

  private fun listed(held: String): List<JSONObject> {
    val read =
      try {
        JSONArray(held)
      } catch (unread: JSONException) {
        JSONArray()
      }
    return (0 until read.length()).mapNotNull { read.optJSONObject(it) }
  }

  fun with(held: String, act: String, todo: String, day: String?): String =
    JSONArray(listed(held) + JSONObject().put("act", act).put("path", todo).put("hash", day)).toString()

  fun without(held: String, press: String): String {
    val taken = named(JSONObject(press))
    return JSONArray(listed(held).filter { named(it) != taken }).toString()
  }
}
