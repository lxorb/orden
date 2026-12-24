use crate::grants::{Grant, BUILT_IN, SIDEBAR};

const SIDEBAR_BEFORE: &str = "nib \u{b7} ";
const BUILT_IN_BEFORE: &str = "nib-";
pub(crate) fn carried(grants: &mut [&mut Grant], labelled: bool) {
    let mut taken: Vec<String> = grants.iter().map(|grant| grant.id.clone()).collect();
    for grant in grants {
        for label in [&mut grant.client, &mut grant.name] {
            if let Some(rest) = label.strip_prefix(SIDEBAR_BEFORE).filter(|_| !labelled) {
                *label = format!("{SIDEBAR}{rest}");
            }
        }
        let Some(rest) = grant.id.strip_prefix(BUILT_IN_BEFORE) else {
            continue;
        };
        let id = format!("{BUILT_IN}{rest}");
        grant.built_in |= grant.client.starts_with(SIDEBAR);
        if grant.built_in && !taken.contains(&id) {
            taken.push(id.clone());
            grant.id = id;
        }
    }
}
#[cfg(test)]
mod tests {
    use super::carried;
    use crate::grants::Grant;

    type Row<'a> = (&'a str, &'a str, &'a str, bool);
    fn carries(labelled: bool, before: &[Row<'_>], after: &[Row<'_>]) {
        let made = |&(id, client, name, built_in): &Row<'_>| Grant {
            name: name.into(),
            built_in,
            ..Grant::own(id.into(), client)
        };
        let mut all: Vec<Grant> = before.iter().map(made).collect();
        carried(&mut all.iter_mut().collect::<Vec<_>>(), labelled);
        let rows = all.iter().map(|one| (&*one.id, &*one.client, &*one.name, one.built_in));
        assert_eq!(rows.collect::<Vec<_>>(), after);
    }
    #[test]
    fn the_sidebar_s_grants_take_the_new_id_and_label_and_nothing_else_does() {
        carries(
            false,
            &[
                ("nib-anthropic", "nib \u{b7} Claude", "nib \u{b7} Claude", false),
                ("nib-openai", "nib \u{b7} OpenAI", "My own OpenAI", false),
                ("claude-code", "Claude Code", "Claude Code", false),
                ("x", "nibbler \u{b7} X", "nib \u{b7}X", false),
                ("nib-foo", "nib-foo", "nib-foo", false),
            ],
            &[
                ("orden-anthropic", "Orden Claude", "Orden Claude", true),
                ("orden-openai", "Orden OpenAI", "My own OpenAI", true),
                ("claude-code", "Claude Code", "Claude Code", false),
                ("x", "nibbler \u{b7} X", "nib \u{b7}X", false),
                ("nib-foo", "nib-foo", "nib-foo", false),
            ],
        );
        let chosen = [("claude-code", "Claude Code", "nib \u{b7} mine", false)];
        carries(true, &chosen, &chosen);
    }
    #[test]
    fn a_grant_never_takes_an_id_another_one_has() {
        carries(
            true,
            &[
                ("orden-anthropic", "Orden Claude", "Mine", true),
                ("nib-anthropic", "Orden Claude", "Older", false),
                ("nib-openai", "Orden OpenAI", "One", false),
                ("nib-openai", "Orden OpenAI", "Two", false),
            ],
            &[
                ("orden-anthropic", "Orden Claude", "Mine", true),
                ("nib-anthropic", "Orden Claude", "Older", true),
                ("orden-openai", "Orden OpenAI", "One", true),
                ("nib-openai", "Orden OpenAI", "Two", true),
            ],
        );
    }
}
