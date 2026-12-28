//! Batch matcher for kind aliases and complete export tokens. The Python caller
//! owns the vocabulary, Unicode folding and all input and output allocations.
use std::slice;

struct Term<'a> {
    kind: &'a [u8],
    words: Vec<&'a [u8]>,
}

fn matches(terms: &[Term], kind: &[u8], path: &[u8]) -> u8 {
    if !path.is_ascii() {
        return 2; // Python decides Unicode alphanumeric boundaries.
    }
    let words = path.split(|c| !c.is_ascii_alphanumeric()).filter(|s| !s.is_empty());
    terms.iter().all(|term| {
        (!term.kind.is_empty() && term.kind == kind)
            || words.clone().any(|word| term.words.iter().any(|w| word.eq_ignore_ascii_case(w)))
    }) as u8
}

fn search(query: &[u8], rows: &[u8], result: &mut [u8]) -> Option<()> {
    let mut terms = Vec::new();
    for part in query.split(|&b| b == 0) {
        let mut fields = part.split(|&b| b == b' ');
        let kind = fields.next()?;
        let words: Vec<_> = fields.collect();
        if words.is_empty() || words.iter().any(|w| w.is_empty()) {
            return None;
        }
        terms.push(Term { kind, words });
    }
    let mut fields = rows.split(|&b| b == 0);
    for r in result {
        *r = matches(&terms, fields.next()?, fields.next()?);
    }
    fields.next().is_none().then_some(())
}

/// # Safety
/// The first two buffers must be readable for their supplied lengths.
/// The third must be exclusively writable for count bytes. No data is retained.
#[no_mangle]
pub unsafe extern "C" fn artbench_search_v1(
    query: *const u8, qlen: usize, rows: *const u8, rlen: usize, out: *mut u8, count: usize,
) -> i32 {
    if query.is_null() || rows.is_null() || out.is_null() {
        return 0;
    }
    let q = unsafe { slice::from_raw_parts(query, qlen) };
    let data = unsafe { slice::from_raw_parts(rows, rlen) };
    let results = unsafe { slice::from_raw_parts_mut(out, count) };
    search(q, data, results).is_some() as i32
}
