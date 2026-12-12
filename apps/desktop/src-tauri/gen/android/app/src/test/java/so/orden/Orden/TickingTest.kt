package so.orden.Orden

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

class TickingTest {
  @Test
  fun aTickIsHandedOverWithTheSpaceAndTheOccurrenceOfItsOwnRow() {
    val json = JSONObject()
    Ticking("t1", "", "2026-11-15").into(json)
    assertEquals("t1", json.getString("tick"))
    assertEquals("", json.getString("tickSpace"))
    assertEquals("2026-11-15", json.getString("tickOccurrence"))
  }

  @Test
  fun aTickFromARowThatNamesNoOccurrenceHandsNoneOver() {
    val json = JSONObject()
    Ticking("t2", "Home", null).into(json)
    assertEquals("t2", json.getString("tick"))
    assertFalse(json.has("tickOccurrence"))
  }
}
