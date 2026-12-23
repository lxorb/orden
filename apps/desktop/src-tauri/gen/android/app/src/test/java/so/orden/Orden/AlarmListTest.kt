package so.orden.Orden

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AlarmListTest {
  private fun alarm(id: String, at: Long, key: String = id) =
    Alarm(id, key, at, "Call the bank", "Plan", "Work", "Plan.md", "abc", 2)

  @Test
  fun aPlanSetsWhatIsStillToComeSoonestFirst() {
    val wanted =
      AlarmList.wanted(listOf(alarm("b", 300), alarm("past", 50), alarm("a", 200)), now = 100)
    assertEquals(listOf("a", "b"), wanted.map { it.id })
  }

  @Test
  fun sixtyFourAreKept() {
    val plan = (1..100).map { alarm(String.format("%016x", it), it * 1000L) }
    val wanted = AlarmList.wanted(plan, now = 0)
    assertEquals(64, wanted.size)
    assertEquals(64_000L, wanted.last().at)
  }

  @Test
  fun aNewPlanCancelsWhatItDropped() {
    val held = listOf(alarm("moved", 200), alarm("kept", 300))
    val wanted = listOf(alarm("kept", 300), alarm("new", 400))
    assertEquals(listOf("moved"), AlarmList.cancelled(held, wanted))
    assertEquals(emptyList<String>(), AlarmList.cancelled(wanted, wanted))
  }

  private class Phone(var held: List<Alarm>) {
    val pending = held.associate { it.id to it.at }.toMutableMap()
    val rang = mutableListOf<String>()

    fun ring(now: Long) {
      val ready = pending.filterValues { it <= now }.keys.toList()
      rang += ready
      pending -= ready.toSet()
    }

    fun snooze(id: String, now: Long) {
      pending[id] = AlarmList.snoozed(now)
    }

    fun plan(plan: List<Alarm>, asked: Set<String>, now: Long, late: List<Alarm> = emptyList()) {
      val turn = AlarmList.turn(held, plan, late, asked, now)
      pending -= turn.cancelled.toSet()
      for (one in turn.set) pending[one.id] = one.at
      held = turn.kept
      rang += late.map { it.id }
    }

    fun boot(now: Long) {
      pending.clear()
      again(now)
    }

    fun again(now: Long) {
      for (one in AlarmList.wanted(held, now)) pending[one.id] = one.at
    }
  }

  @Test
  fun aDueAlarmNotDeliveredYetOutlivesANewPlanAndRingsOnce() {
    val phone = Phone(listOf(alarm("late", 50)))
    phone.plan(listOf(alarm("new", 300)), setOf("late"), now = 100)
    phone.ring(now = 110)
    phone.plan(listOf(alarm("new", 300)), setOf("late"), now = 120)
    phone.ring(now = 200)
    assertEquals(listOf("late"), phone.rang)
  }

  @Test
  fun anAlarmWhoseMomentSlippedIntoThePastRingsOnceAndItsSnoozeGoesWithTheTodo() {
    val phone = Phone(listOf(alarm("at-nine-in-zurich", 500, "nine")))
    val late = alarm("at-nine-in-tokyo", 50, "nine")
    phone.plan(emptyList(), setOf("nine"), now = 100, late = listOf(late))
    phone.plan(emptyList(), setOf("nine"), now = 110)
    phone.boot(now = 120)
    phone.snooze(late.id, now = 130)
    phone.plan(emptyList(), setOf("nine"), now = 140)
    assertEquals(setOf(late.id), phone.pending.keys)
    phone.plan(emptyList(), emptySet(), now = 150)
    phone.ring(now = Long.MAX_VALUE)
    assertEquals(listOf(late.id), phone.rang)
  }

  @Test
  fun anAlarmThatRangOrWasDismissedStaysQuietThroughPlansRestartsAndABoot() {
    val phone = Phone(listOf(alarm("rang", 50)))
    phone.ring(now = 50)
    phone.plan(emptyList(), setOf("rang"), now = 60)
    phone.plan(emptyList(), setOf("rang"), now = 70)
    phone.again(now = 80)
    phone.boot(now = 90)
    phone.plan(emptyList(), setOf("rang"), now = 100)
    assertTrue(phone.pending.isEmpty())
    phone.ring(now = Long.MAX_VALUE)
    assertEquals(listOf("rang"), phone.rang)
  }

  @Test
  fun aSnoozeOutlivesANewPlanAndRingsOnce() {
    val phone = Phone(listOf(alarm("one", 50)))
    phone.ring(now = 50)
    phone.snooze("one", now = 60)
    phone.plan(emptyList(), setOf("one"), now = 70)
    phone.again(now = 80)
    phone.ring(now = AlarmList.snoozed(60))
    phone.plan(emptyList(), setOf("one"), now = AlarmList.snoozed(70))
    phone.boot(now = AlarmList.snoozed(80))
    phone.ring(now = Long.MAX_VALUE)
    assertEquals(listOf("one", "one"), phone.rang)
  }

  @Test
  fun aSnoozeRingsAtItsOwnMomentWhereverThePhoneMoves() {
    val phone = Phone(listOf(alarm("at-nine-in-zurich", 50, "nine")))
    phone.ring(now = 50)
    phone.snooze("at-nine-in-zurich", now = 60)
    phone.plan(emptyList(), setOf("nine"), now = 70)
    val west = alarm("at-nine-in-new-york", AlarmList.snoozed(1_000), "nine")
    phone.plan(listOf(west), setOf("nine"), now = 80)
    assertEquals(AlarmList.snoozed(60), phone.pending["at-nine-in-zurich"])
    assertEquals(west.at, phone.pending[west.id])
  }

  @Test
  fun aTodoDoneOnAnotherDeviceStaysQuietWhetherComingDueOrSnoozed() {
    val phone = Phone(listOf(alarm("coming", 500), alarm("due", 50), alarm("snoozed", 40)))
    phone.ring(now = 40)
    phone.snooze("snoozed", now = 45)
    phone.plan(emptyList(), emptySet(), now = 100)
    phone.again(now = 110)
    phone.boot(now = 120)
    phone.ring(now = Long.MAX_VALUE)
    assertEquals(listOf("snoozed"), phone.rang)
  }

  @Test
  fun anAlarmIsKnownToTheSystemByItsIdsFirstDigits() {
    assertEquals(0x00ff00ff, AlarmList.requestCode("00ff00ff00ff00ff"))
    assertEquals(
      AlarmList.requestCode("deadbeef00000000"),
      AlarmList.requestCode("deadbeef11111111"),
    )
  }

  @Test
  fun aSnoozeRingsFifteenMinutesOn() {
    assertEquals(1_000L + 15 * 60_000L, AlarmList.snoozed(1_000L))
  }

  @Test
  fun aPushForAReminderThePhoneRingsItselfIsKnown() {
    val held = listOf(alarm("set", 500))
    val rung = mapOf("rang" to 100L)
    assertTrue(AlarmList.known("set", held, rung, now = 200))
    assertTrue(AlarmList.known("rang", held, rung, now = 200))
    assertFalse(AlarmList.known("other", held, rung, now = 200))
    assertFalse(AlarmList.known("rang", held, rung, now = 100 + AlarmList.REMEMBERED_MS))
  }
}
