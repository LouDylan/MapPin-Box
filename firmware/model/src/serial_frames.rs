// SPDX-License-Identifier: MIT
//! Streaming USB framing. A body may contain any byte, including line breaks.

use crate::provisioning::{LEGACY_USB_PREFIX, MAX_PAIRING_RECORD_BYTES, USB_PREFIX, valid_payload};
use std::time::Duration;

const MAX_LINE: usize = 160;
const BODY_TIMEOUT: Duration = Duration::from_secs(15);

pub enum Frame {
    Info(&'static str),
    Provision {
        prefix: &'static str,
        kind: &'static str,
        digest: String,
        /// Only verified bytes are exposed. A checksum failure still needs a reply.
        payload: Option<Vec<u8>>,
    },
}

struct Transfer {
    prefix: &'static str,
    kind: &'static str,
    digest: String,
    length: usize,
    bytes: Vec<u8>,
    deadline: Duration,
}

#[derive(Default)]
pub struct Decoder {
    line: Vec<u8>,
    discarding: bool,
    body: Option<Transfer>,
}

impl Decoder {
    /// Supply monotonic time since startup, including on idle reads (empty slices).
    pub fn feed(&mut self, mut input: &[u8], now: Duration, mut emit: impl FnMut(Frame)) {
        if self.body.as_ref().is_some_and(|body| now >= body.deadline) {
            self.body = None;
        }
        while !input.is_empty() {
            if let Some(body) = &mut self.body {
                let count = input.len().min(body.length - body.bytes.len());
                body.bytes.extend_from_slice(&input[..count]);
                input = &input[count..];
                if body.bytes.len() == body.length {
                    let body = self.body.take().unwrap();
                    let valid = valid_payload(&body.bytes, body.length, &body.digest);
                    emit(Frame::Provision {
                        prefix: body.prefix,
                        kind: body.kind,
                        digest: body.digest,
                        payload: valid.then_some(body.bytes),
                    });
                }
                continue;
            }

            let byte = input[0];
            input = &input[1..];
            if byte == b'\n' {
                if !self.discarding {
                    self.body = parse_line(&self.line, now, &mut emit);
                }
                self.line.clear();
                self.discarding = false;
            } else if self.line.len() == MAX_LINE {
                self.discarding = true;
            } else {
                self.line.push(byte);
            }
        }
    }
}

fn parse_line(line: &[u8], now: Duration, emit: &mut impl FnMut(Frame)) -> Option<Transfer> {
    let mut words = std::str::from_utf8(line).ok()?.split_ascii_whitespace();
    let command = words.next()?;
    let (name, verb) = command.rsplit_once('-')?;
    let prefix = [USB_PREFIX, LEGACY_USB_PREFIX]
        .into_iter()
        .find(|p| *p == name)?;
    if verb == "INFO/1" && words.next().is_none() {
        emit(Frame::Info(prefix));
        return None;
    }
    if verb != "PROVISION/1" {
        return None;
    }
    let (kind, max) = match words.next()? {
        "pairing" => ("pairing", MAX_PAIRING_RECORD_BYTES),
        "amap" => ("amap", 1024),
        _ => return None,
    };
    let length = words.next()?.parse::<usize>().ok()?;
    let digest = words.next()?;
    if !(1..=max).contains(&length)
        || digest.len() != 64
        || !digest.bytes().all(|b| b.is_ascii_hexdigit())
        || words.next().is_some()
    {
        return None;
    }
    let mut bytes = Vec::new();
    bytes.try_reserve_exact(length).ok()?;
    Some(Transfer {
        prefix,
        kind,
        digest: digest.to_ascii_lowercase(),
        length,
        bytes,
        deadline: now.saturating_add(BODY_TIMEOUT),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    // SHA-256 of b"a\nb", with a newline inside the binary payload.
    const DIGEST: &str = "7e18f737311b2dc3b2f269dd78396b0351f14fb66efa879f768cb23181883c78";

    #[test]
    fn accepts_both_prefixes_and_all_split_points() {
        for prefix in [USB_PREFIX, LEGACY_USB_PREFIX] {
            for kind in ["amap", "pairing"] {
                let packet = format!(
                    "{prefix}-PROVISION/1 {kind} 3 {}\r\na\nb",
                    DIGEST.to_uppercase()
                );
                for at in 0..=packet.len() {
                    let mut decoder = Decoder::default();
                    let mut received = Vec::new();
                    for chunk in [&packet.as_bytes()[..at], &[], &packet.as_bytes()[at..]] {
                        decoder.feed(chunk, Duration::ZERO, |f| received.push(f));
                    }
                    let [
                        Frame::Provision {
                            prefix: p,
                            kind: k,
                            digest,
                            payload: Some(bytes),
                        },
                    ] = received.as_slice()
                    else {
                        panic!("unexpected frame at split {at}");
                    };
                    assert_eq!(
                        (*p, *k, digest.as_str(), bytes.as_slice()),
                        (prefix, kind, DIGEST, &b"a\nb"[..])
                    );
                }
            }
        }
    }

    #[test]
    fn consumes_consecutive_mixed_frames() {
        let packet = format!(
            "{LEGACY_USB_PREFIX}-INFO/1\n{USB_PREFIX}-PROVISION/1 pairing 3 {DIGEST}\na\nb{USB_PREFIX}-INFO/1\n"
        );
        let mut frames = Vec::new();
        Decoder::default().feed(packet.as_bytes(), Duration::ZERO, |f| frames.push(f));
        assert!(matches!(
            frames.as_slice(),
            [
                Frame::Info(LEGACY_USB_PREFIX),
                Frame::Provision {
                    payload: Some(_),
                    ..
                },
                Frame::Info(USB_PREFIX)
            ]
        ));
    }

    #[test]
    fn rejects_bad_checksum_and_resumes_at_exact_byte_count() {
        let packet = format!(
            "{USB_PREFIX}-PROVISION/1 pairing 3 {DIGEST}\na\0b{LEGACY_USB_PREFIX}-INFO/1\n"
        );
        let mut frames = Vec::new();
        Decoder::default().feed(packet.as_bytes(), Duration::ZERO, |f| frames.push(f));
        assert!(matches!(
            frames.as_slice(),
            [
                Frame::Provision { payload: None, .. },
                Frame::Info(LEGACY_USB_PREFIX)
            ]
        ));
    }

    #[test]
    fn discards_entire_overlong_line_even_when_fragmented() {
        let mut decoder = Decoder::default();
        let info = format!("{USB_PREFIX}-INFO/1");
        let line = format!("{info:160} \n{info:160}\n");
        let mut count = 0;
        for chunk in line.as_bytes().chunks(7) {
            decoder.feed(chunk, Duration::ZERO, |_| count += 1);
        }
        assert_eq!(count, 1);
    }

    #[test]
    fn invalid_headers_never_start_a_transfer() {
        let mut decoder = Decoder::default();
        for fields in [
            format!("pairing 0 {DIGEST}"),
            format!("pairing {} {DIGEST}", MAX_PAIRING_RECORD_BYTES + 1),
            format!("amap 1025 {DIGEST}"),
            format!("other 1 {DIGEST}"),
            format!("amap 1 {DIGEST} extra"),
            format!("pairing 1 {}", "g".repeat(64)),
            "pairing 1 a".into(),
        ] {
            let line = format!("{USB_PREFIX}-PROVISION/1 {fields}\n");
            decoder.feed(line.as_bytes(), Duration::ZERO, |_| {
                panic!("invalid header")
            });
            assert!(decoder.body.is_none());
        }
    }

    #[test]
    fn idle_reads_preserve_fragments_but_do_not_extend_deadline() {
        let mut decoder = Decoder::default();
        let start = format!("{USB_PREFIX}-PROVISION/1 pairing 3 {DIGEST}\na");
        decoder.feed(start.as_bytes(), Duration::ZERO, |_| panic!());
        decoder.feed(&[], Duration::from_secs(13), |_| panic!());
        decoder.feed(b"\n", Duration::from_secs(14), |_| panic!());
        assert_eq!(decoder.body.as_ref().unwrap().bytes, b"a\n");
        let info = format!("{LEGACY_USB_PREFIX}-INFO/1\n");
        let mut frames = Vec::new();
        decoder.feed(info.as_bytes(), Duration::from_secs(15), |f| frames.push(f));
        assert!(matches!(
            frames.as_slice(),
            [Frame::Info(LEGACY_USB_PREFIX)]
        ));
    }
}
