package so.orden.Orden

import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Test

class TodayWidgetTest {
  @Test
  fun aRowCarriesTheOccurrenceItShowsForItsTickAndAnOlderRowCarriesNone() {
    val tasks =
      TodayWidget.tasksOf(
        JSONArray(
          """[{"text":"Pay rent","at":"t1","space":"","path":"t1","occurrence":"2026-11-15"},""" +
            """{"text":"Water","at":"t2","path":"t2","occurrence":""},""" +
            """{"text":"Read","at":"t3","space":"Home","path":"t3"},{"text":"","at":"t4"}]""",
        ),
        5,
      )
    assertEquals(listOf("t1", "t2", "t3"), tasks.map { it.at })
    assertEquals(listOf("2026-11-15", "", null), tasks.map { it.occurrence })
    assertEquals(listOf("", "", "Home"), tasks.map { it.space })
  }
}
