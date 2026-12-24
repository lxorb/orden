package so.orden.Orden

import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

class PressesTest {
  @Test
  fun aPressStaysUntilItIsNamedAndTheOthersStayAfterIt() {
    val both = Presses.with(Presses.with("not json", "done", "t1", "2026-11-15"), "done", "t2", null)
    val listed = JSONArray(both)
    assertEquals("2026-11-15", listed.getJSONObject(0).getString("hash"))
    assertFalse(listed.getJSONObject(1).has("hash"))
    val left = Presses.without(both, listed.getJSONObject(0).toString())
    assertEquals("t2", JSONArray(left).getJSONObject(0).getString("path"))
    assertEquals("[]", Presses.without(left, listed.getJSONObject(1).toString()))
  }

  @Test
  fun aPressForAnotherDayIsAnotherPress() {
    val held = Presses.with("[]", "done", "t1", "2026-11-22")
    assertEquals(held, Presses.without(held, """{"act":"done","path":"t1","hash":"2026-11-15"}"""))
  }
}
