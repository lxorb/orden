package so.orden.Orden

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class AlarmListTest {
  private fun alarm(id: String, at: Long, key: String = id) =
    Alarm(id, key, at, "Call the bank", "Plan", "Work", "Plan.md", "abc", 2)

  private class Phone(var held: List<Alarm>) {
    var wake: Long? = held.mapNotNull { it.next }.minOrNull()
    val rang = mutableListOf<String>()

    fun turn(now: Long, change: (List<Alarm>) -> List<Alarm> = { it }) {
      val turn = AlarmList.next(change(held), now)
      rang += turn.ring.map { it.id }
      held = turn.held
      wake = turn.wake
    }

    fun runs(until: Long) {
      while (true) {
        val at = wake ?: return
        if (at > until) return
        turn(at)
      }
    }

    fun off() {
      wake = null
    }

    fun plan(plan: List<Alarm>, asked: Set<String>, now: Long, late: List<Alarm> = emptyList()) =
      turn(now) { AlarmList.planned(it, plan + late, asked, now) }

    fun snooze(id: String, now: Long) =
      turn(now) { held -> AlarmList.snoozed(held, held.first { it.id == id }, now) }
  }

  @Test
  fun thePhoneWakesForTheSoonestAndThenForTheNext() {
    val phone = Phone(emptyList())
    phone.plan(listOf(alarm("b", 300), alarm("a", 200)), setOf("a", "b"), now = 100)
    assertEquals(200L, phone.wake)
    phone.runs(until = 250)
    assertEquals(listOf("a"), phone.rang)
    assertEquals(300L, phone.wake)
    phone.runs(until = 300)
    assertEquals(listOf("a", "b"), phone.rang)
    assertNull(phone.wake)
  }

  @Test
  fun aReminderThatCameDueWhileThePhoneWasOffRingsOnceAtTheStart() {
    val phone = Phone(listOf(alarm("missed", 50), alarm("coming", 300)))
    phone.off()
    phone.turn(now = 100)
    phone.turn(now = 110)
    assertEquals(listOf("missed"), phone.rang)
    phone.off()
    phone.turn(now = 200)
    phone.runs(until = Long.MAX_VALUE)
    assertEquals(listOf("missed", "coming"), phone.rang)
  }

  @Test
  fun aReminderThatCameDueWhileTheAppWasStoppedRingsOnceWithTheNextPlan() {
    val phone = Phone(listOf(alarm("missed", 50)))
    phone.off()
    phone.plan(emptyList(), setOf("missed"), now = 100)
    phone.plan(emptyList(), setOf("missed"), now = 110)
    phone.runs(until = Long.MAX_VALUE)
    assertEquals(listOf("missed"), phone.rang)
  }

  @Test
  fun whatCameDueTogetherIsToldInOneTurnNewestFirst() {
    val turn = AlarmList.next(listOf(alarm("old", 10), alarm("new", 90), alarm("ahead", 200)), 100)
    assertEquals(listOf("new", "old"), turn.ring.map { it.id })
    assertEquals(200L, turn.wake)
  }

  @Test
  fun aPlanThatArrivesAsItsMomentPassesStillRings() {
    val phone = Phone(emptyList())
    phone.plan(listOf(alarm("now", 100)), setOf("now"), now = 101)
    assertEquals(listOf("now"), phone.rang)
  }

  @Test
  fun theMarkDecidesAndNotTheClock() {
    val phone = Phone(listOf(alarm("rang", 500)))
    phone.runs(until = 500)
    phone.turn(now = 100)
    phone.plan(listOf(alarm("rang", 500)), setOf("rang"), now = 110)
    phone.runs(until = Long.MAX_VALUE)
    assertEquals(listOf("rang"), phone.rang)
  }

  @Test
  fun aReminderThePlanDroppedDoesNotRing() {
    val phone = Phone(listOf(alarm("moved", 200, "nine"), alarm("kept", 300)))
    phone.plan(
      listOf(alarm("kept", 300), alarm("later", 400, "nine")),
      setOf("nine", "kept"),
      now = 100,
    )
    phone.runs(until = Long.MAX_VALUE)
    assertEquals(listOf("kept", "later"), phone.rang)
  }

  @Test
  fun anAlarmWhoseMomentSlippedIntoThePastRingsOnceAndItsSnoozeGoesWithTheTodo() {
    val phone = Phone(listOf(alarm("at-nine-in-zurich", 500, "nine")))
    val late = alarm("at-nine-in-tokyo", 50, "nine")
    phone.plan(emptyList(), setOf("nine"), now = 100, late = listOf(late))
    phone.plan(emptyList(), setOf("nine"), now = 110, late = listOf(late))
    phone.off()
    phone.turn(now = 120)
    phone.snooze(late.id, now = 130)
    phone.plan(emptyList(), setOf("nine"), now = 140)
    assertEquals(130 + AlarmList.SNOOZE_MS, phone.wake)
    phone.plan(emptyList(), emptySet(), now = 150)
    assertNull(phone.wake)
    assertEquals(listOf(late.id), phone.rang)
  }

  @Test
  fun aSnoozeOutlivesANewPlanAndAPhoneSwitchedOffAndRingsOnce() {
    val phone = Phone(listOf(alarm("one", 50)))
    phone.runs(until = 50)
    phone.snooze("one", now = 60)
    phone.plan(emptyList(), setOf("one"), now = 70)
    phone.off()
    phone.turn(now = 80)
    phone.runs(until = Long.MAX_VALUE)
    phone.plan(emptyList(), setOf("one"), now = 70 + AlarmList.SNOOZE_MS)
    phone.off()
    phone.turn(now = 80 + AlarmList.SNOOZE_MS)
    phone.runs(until = Long.MAX_VALUE)
    assertEquals(listOf("one", "one"), phone.rang)
  }

  @Test
  fun aSnoozeRingsAtItsOwnMomentWhereverThePhoneMoves() {
    val phone = Phone(listOf(alarm("at-nine-in-zurich", 50, "nine")))
    phone.runs(until = 50)
    phone.snooze("at-nine-in-zurich", now = 60)
    val west = alarm("at-nine-in-new-york", 1_000 + AlarmList.SNOOZE_MS, "nine")
    phone.plan(listOf(west), setOf("nine"), now = 80)
    assertEquals(60 + AlarmList.SNOOZE_MS, phone.wake)
    phone.runs(until = Long.MAX_VALUE)
    assertEquals(listOf("at-nine-in-zurich", "at-nine-in-zurich", west.id), phone.rang)
  }

  @Test
  fun aTodoDoneOnAnotherDeviceStaysQuietWhetherComingDueOrSnoozed() {
    val phone = Phone(listOf(alarm("coming", 500), alarm("due", 90), alarm("snoozed", 40)))
    phone.runs(until = 40)
    phone.snooze("snoozed", now = 45)
    phone.off()
    phone.plan(emptyList(), emptySet(), now = 100)
    phone.turn(now = 120)
    phone.runs(until = Long.MAX_VALUE)
    assertEquals(listOf("snoozed"), phone.rang)
  }

  @Test
  fun aReminderShownAfterItsDayNoLongerSaysToday() {
    val alarm = alarm("one", 50).copy(body = "Due today", until = 100, after = "Overdue")
    assertEquals("Due today", AlarmList.wordsAt(alarm, now = 99))
    assertEquals("Overdue", AlarmList.wordsAt(alarm, now = 100))
  }

  @Test
  fun anAlarmIsKnownToTheSystemByItsIdsFirstDigits() {
    assertEquals(0x00ff00ff, AlarmList.requestCode("00ff00ff00ff00ff"))
    assertEquals(
      AlarmList.requestCode("deadbeef00000000"),
      AlarmList.requestCode("deadbeef11111111"),
    )
  }
}
