package so.orden.Orden

data class Alarm(
  val id: String,
  val key: String,
  val at: Long,
  val title: String,
  val body: String,
  val space: String,
  val path: String,
  val hash: String,
  val line: Int,
  val next: Long? = at,
  val until: Long = Long.MAX_VALUE,
  val after: String = body,
)

object AlarmList {
  const val SNOOZE_MS = 15 * 60_000L

  data class Turn(val ring: List<Alarm>, val held: List<Alarm>, val wake: Long?)

  fun next(held: List<Alarm>, now: Long): Turn {
    val (due, quiet) = held.partition { it.next != null && it.next <= now }
    return Turn(
      due.sortedByDescending { it.next },
      due.map { it.copy(next = null) } + quiet,
      quiet.mapNotNull { it.next }.minOrNull(),
    )
  }

  fun planned(held: List<Alarm>, plan: List<Alarm>, asked: Set<String>, now: Long): List<Alarm> {
    val before = held.associateBy { it.id }
    val sent = plan.associateBy { it.id }
    return held.filter { it.id !in sent && it.at <= now && it.key in asked } +
      sent.values.map { one -> before[one.id]?.let { one.copy(next = it.next) } ?: one }
  }

  fun snoozed(held: List<Alarm>, alarm: Alarm, now: Long): List<Alarm> =
    held.filter { it.id != alarm.id } + alarm.copy(next = now + SNOOZE_MS)

  fun wordsAt(alarm: Alarm, now: Long): String = if (now < alarm.until) alarm.body else alarm.after

  fun requestCode(id: String): Int = id.take(8).toLongOrNull(16)?.toInt() ?: id.hashCode()
}
