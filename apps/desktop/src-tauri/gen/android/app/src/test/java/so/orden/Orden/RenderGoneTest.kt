package so.orden.Orden

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class RenderGoneTest {
  private fun died(vararg at: Long): List<Long> =
    at.fold(emptyList()) { held, now -> RenderGone.counted(held, now) }

  @Test
  fun aPageThatDiesIsDrawnAgain() {
    assertFalse(RenderGone.givesUp(died(1_000)))
  }

  @Test
  fun threeDeathsWithinAMinuteAreEachDrawnAgain() {
    assertFalse(RenderGone.givesUp(died(1_000, 2_000, 3_000)))
  }

  @Test
  fun aFourthWithinTheMinuteEndsTheApp() {
    assertTrue(RenderGone.givesUp(died(1_000, 2_000, 3_000, 4_000)))
    assertTrue(RenderGone.givesUp(died(0, 20_000, 40_000, 59_999)))
  }

  @Test
  fun deathsMoreThanAMinuteApartNeverEndIt() {
    val held = died(*LongArray(20) { it * RenderGone.WITHIN_MS })
    assertFalse(RenderGone.givesUp(held))
    assertEquals(1, held.size)
  }

  @Test
  fun onlyTheLastMinuteIsKept() {
    assertEquals(listOf(50_000L, 70_000L, 100_000L), died(0, 10_000, 50_000, 70_000, 100_000))
  }
}
