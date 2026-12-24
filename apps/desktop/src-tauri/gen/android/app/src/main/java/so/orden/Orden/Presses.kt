package so.orden.Orden

import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

internal class Presses(private vararg val names: String) {
  private fun named(press: JSONObject) = names.map { press.optString(it) }

  private fun listed(held: String): List<JSONObject> {
    val read =
      try {
        JSONArray(held)
      } catch (unread: JSONException) {
        JSONArray()
      }
    return (0 until read.length()).mapNotNull { read.optJSONObject(it) }
  }

  fun with(held: String, press: JSONObject): String = JSONArray(listed(held) + press).toString()

  fun without(held: String, press: String): String {
    val taken = named(JSONObject(press))
    return JSONArray(listed(held).filter { named(it) != taken }).toString()
  }
}
