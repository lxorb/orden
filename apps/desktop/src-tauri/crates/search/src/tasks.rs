use crate::{written, Written};

pub struct TaskItem {
    pub done: bool,
    pub mark: char,
    pub indent: usize,
    pub marker: usize,
}
static TASK: Written =
    Written::new(|| written(r"^([ \t]*)(?:[-*+]|[0-9]{1,9}[.)])[ \t]+\[([^\]])\](?:[ \t]+|$)"));
#[must_use]
pub fn task_at(line: &str) -> Option<TaskItem> {
    let found = TASK.captures(line)?;
    let mark = found[2].chars().next()?;
    Some(TaskItem { done: mark != ' ', mark, indent: found[1].len(), marker: found[0].len() })
}
#[cfg(test)]
mod tests {
    use super::task_at;

    fn words(line: &str) -> Option<&str> {
        task_at(line).and_then(|task| line.get(task.marker..))
    }
    #[test]
    fn a_task_is_a_marker_a_box_and_what_comes_after_it() {
        let task = task_at("- [ ] buy milk").expect("a task");
        assert!(!task.done);
        assert_eq!(task.marker, 6);
        assert_eq!(words("- [ ] buy milk"), Some("buy milk"));
        for line in ["- [x] a", "- [X] a", "- [-] a", "- [/] a"] {
            assert!(task_at(line).expect(line).done, "{line}");
        }
        assert!(!task_at("- [ ] a").expect("a task").done);
        for line in ["- [ ] a", "* [ ] a", "+ [ ] a", "1. [ ] a", "2) [ ] a"] {
            assert!(task_at(line).is_some(), "{line}");
        }
        let task = task_at("    - [x] nested").expect("a task");
        assert_eq!(task.indent, 4);
        assert_eq!(task.marker, 10);
        assert_eq!(words("    - [x] nested"), Some("nested"));
        assert_eq!(words("- [ ]"), Some(""));
    }
    #[test]
    fn the_box_says_what_is_in_it_as_written() {
        for (line, mark) in [("- [ ] a", ' '), ("- [/] a", '/'), ("- [-] a", '-'), ("- [é] a", 'é')]
        {
            assert_eq!(task_at(line).expect(line).mark, mark, "{line}");
        }
        assert_eq!(task_at("\t- [x] a").expect("a task").indent, 1);
    }
    #[test]
    fn and_a_list_a_sentence_or_an_empty_box_is_not_one() {
        for line in [
            "- buy milk",
            "a [x] in a sentence",
            "- [] buy milk",
            "- [xx] buy milk",
            "-[ ] buy milk",
            "",
        ] {
            assert!(task_at(line).is_none(), "{line}");
        }
    }
}
