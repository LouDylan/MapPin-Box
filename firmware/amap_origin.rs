// Only a public HTTPS origin may enter the firmware, never a path or token.
pub fn valid_origin(value: &str) -> bool {
    let Some(host) = value.strip_prefix("https://") else {
        return false;
    };
    host.len() <= 253
        && host
            .rsplit_once('.')
            .is_some_and(|(_, tld)| tld.len() >= 2 && tld.bytes().all(|c| c.is_ascii_alphabetic()))
        && host.split('.').all(|label| {
            (1..=63).contains(&label.len())
                && !label.starts_with('-')
                && !label.ends_with('-')
                && label
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || c == b'-')
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn build_rejects_non_origins_and_private_parameters() {
        assert!(valid_origin("https://my-worker.example.workers.dev"));
        for value in [
            "http://foo.test",
            "https://foo.test/",
            "https://foo.test:8080",
            "https://foo.test/api",
            "https://foo.test?key=private",
            "https://foo.test#frag",
            "https://secret@foo.test",
            "https://127.0.0.1",
            "https://.test",
            "https://foo..test",
            "https://foo.test\n",
        ] {
            assert!(!valid_origin(value));
        }
    }
}
