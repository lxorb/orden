package so.orden.Orden

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

class PressesTest {
  private val reminders = Presses("act", "path", "hash")
  private val timer = Presses("do", "id", "at")

  private fun done(todo: String, day: String?) = JSONObject().put("act", "done").put("path", todo).put("hash", day)

  @Test
  fun aPressStaysUntilItIsNamedAndTheOthersStayAfterIt() {
    val both = reminders.with(reminders.with("not json", done("t1", "2026-11-15")), done("t2", null))
    val listed = JSONArray(both)
    assertEquals("2026-11-15", listed.getJSONObject(0).getString("hash"))
    assertFalse(listed.getJSONObject(1).has("hash"))
    val left = reminders.without(both, listed.getJSONObject(0).toString())
    assertEquals("t2", JSONArray(left).getJSONObject(0).getString("path"))
    assertEquals("[]", reminders.without(left, listed.getJSONObject(1).toString()))
  }

  @Test
  fun aPressForAnotherDayIsAnotherPress() {
    val held = reminders.with("[]", done("t1", "2026-11-22"))
    assertEquals(held, reminders.without(held, """{"act":"done","path":"t1","hash":"2026-11-15"}"""))
  }

  @Test
  fun aPressOnTheTimerIsNamedByWhatItDoesAndItsMoment() {
    val start = JSONObject().put("do", "start").put("id", "a1").put("at", 1700000000000L)
    val stop = JSONObject().put("do", "stop").put("at", 1700000060000L)
    val held = timer.with(timer.with("[]", start), stop)
    assertEquals(held, timer.without(held, """{"do":"stop","at":1700000000000}"""))
    val left = timer.without(held, """{"do":"start","id":"a1","at":1700000000000}""")
    assertEquals("stop", JSONArray(left).getJSONObject(0).getString("do"))
    assertEquals("[]", timer.without(left, """{"do":"stop","at":1700000060000}"""))
  }

  @Test
  fun aChatReadFurtherWhileThePageKeptTheFirstReadStays() {
    val reads = Presses("chat", "seq")
    val further = ChatPushes.taken(ChatPushes.taken("[]", "c_1", "m1", 3), "c_1", "m2", 4)
    assertEquals(further, reads.without(further, """{"chat":"c_1","seq":3}"""))
    assertEquals("[]", reads.without(further, """{"chat":"c_1","seq":4}"""))
  }
}
