use serde::Deserialize;
use std::collections::HashMap;
use std::sync::atomic::{AtomicU32, Ordering};

const WHOLE: u32 = 0;
static ASKED: AtomicU32 = AtomicU32::new(WHOLE + 1);

#[derive(Deserialize, Debug)]
#[serde(deny_unknown_fields)]
pub struct Piece {
    pub claim: String,
    pub write: u32,
    pub from: usize,
    pub size: usize,
}
struct Coming {
    write: u32,
    bytes: Vec<u8>,
}
struct Going {
    bytes: Vec<u8>,
    from: usize,
    most: usize,
}
#[derive(Default)]
pub struct Passing {
    coming: HashMap<String, Coming>,
    going: HashMap<u32, Going>,
}
impl Passing {
    pub fn came(&mut self, piece: &Piece, bytes: &[u8]) -> Result<Option<Vec<u8>>, String> {
        let was = self.coming.remove(&piece.claim).filter(|_| piece.from > 0);
        let mut held = was.unwrap_or(Coming { write: piece.write, bytes: Vec::new() });
        held.bytes.extend_from_slice(bytes);
        let to = piece.from.saturating_add(bytes.len());
        if held.write != piece.write || held.bytes.len() != to || to > piece.size {
            return Err("the sync store was sent a piece that does not follow".to_owned());
        }
        if to == piece.size {
            return Ok(Some(held.bytes));
        }
        self.coming.insert(piece.claim.clone(), held);
        Ok(None)
    }
    pub fn goes(&mut self, bytes: Vec<u8>, most: usize) -> Vec<u8> {
        self.next(Going { bytes, from: 0, most: most.max(1) })
    }
    pub fn goes_on(&mut self, asked: u32) -> Result<Vec<u8>, String> {
        let going = self.going.remove(&asked);
        Ok(self.next(going.ok_or("the sync store has no more of that answer")?))
    }
    fn next(&mut self, mut going: Going) -> Vec<u8> {
        let rest = &going.bytes[going.from..];
        let piece = &rest[..going.most.min(rest.len())];
        let more =
            if piece.len() == rest.len() { WHOLE } else { ASKED.fetch_add(1, Ordering::Relaxed) };
        let out = [&more.to_be_bytes(), piece].concat();
        if more != WHOLE {
            going.from += piece.len();
            self.going.insert(more, going);
        }
        out
    }
}
#[cfg(test)]
mod tests {
    use super::{Passing, Piece};

    fn piece(claim: &str, write: u32, from: usize, size: usize) -> Piece {
        Piece { claim: claim.to_owned(), write, from, size }
    }
    #[test]
    fn a_write_is_whole_or_it_is_nothing() {
        let mut passing = Passing::default();
        let sent: Vec<u8> = (0..10).collect();
        assert_eq!(passing.came(&piece("a", 1, 0, 10), &sent), Ok(Some(sent.clone())));
        assert_eq!(passing.came(&piece("a", 2, 0, 10), &sent[..4]), Ok(None));
        assert_eq!(passing.came(&piece("b", 1, 0, 3), &[7]), Ok(None), "another window's");
        assert_eq!(passing.came(&piece("a", 2, 4, 10), &sent[4..8]), Ok(None));
        assert_eq!(passing.came(&piece("b", 1, 1, 3), &[8, 9]), Ok(Some(vec![7, 8, 9])));
        assert_eq!(passing.came(&piece("a", 2, 8, 10), &sent[8..]), Ok(Some(sent.clone())));
        assert!(passing.came(&piece("a", 2, 8, 10), &sent[8..]).is_err(), "sent again");

        assert_eq!(passing.came(&piece("a", 3, 0, 10), &sent[..4]), Ok(None));
        assert_eq!(passing.came(&piece("a", 4, 0, 10), &sent[..4]), Ok(None), "begun anew");
        assert!(passing.came(&piece("a", 3, 4, 10), &sent[4..]).is_err(), "of the write before");
        assert!(passing.came(&piece("a", 4, 4, 10), &sent[4..]).is_err(), "and nothing is left");
        assert_eq!(passing.came(&piece("a", 5, 0, 10), &sent[..4]), Ok(None));
        assert!(passing.came(&piece("a", 5, 5, 10), &sent[5..]).is_err(), "one is missing");
        assert!(passing.came(&piece("a", 6, 0, 9), &sent).is_err(), "more than was said");
    }
    #[test]
    fn an_answer_goes_in_pieces_and_each_is_asked_for_once() {
        let whole = |passing: &mut Passing, bytes: &[u8], most: usize| {
            let (mut out, mut pieces) = (Vec::new(), 0);
            let mut piece = passing.goes(bytes.to_vec(), most);
            loop {
                pieces += 1;
                let (more, rest) = piece.split_at(4);
                let more = u32::from_be_bytes(more.try_into().expect("four"));
                out.extend_from_slice(rest);
                if more == 0 {
                    return (out, pieces);
                }
                piece = passing.goes_on(more).expect("more");
                assert!(passing.goes_on(more).is_err(), "asked for twice");
            }
        };
        let mut passing = Passing::default();
        let sent: Vec<u8> = (0..10).collect();
        for (most, pieces) in [(3, 4), (5, 2), (9, 2), (10, 1), (11, 1), (0, 10)] {
            assert_eq!(whole(&mut passing, &sent, most), (sent.clone(), pieces));
        }
        assert_eq!(whole(&mut passing, &[], 4), (Vec::new(), 1));
        assert!(passing.going.is_empty() && passing.coming.is_empty());
    }
}
