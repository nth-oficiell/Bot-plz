//! Le texte d'une notification Windows (XML) : le titre et la suite.
fn plain(t: &str) -> String {
    let t = t.trim().trim_start_matches("<![CDATA[").trim_end_matches("]]>");
    t.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&apos;", "'").replace("&#39;", "'").replace("&amp;", "&").split_whitespace().collect::<Vec<_>>().join(" ")
}

pub fn read(xml: &str) -> Option<(String, String)> {
    let mut found = vec![];
    let mut rest = xml;
    while let Some(i) = rest.find("<text") {
        rest = &rest[i + 5..];
        let Some(open) = rest.find('>') else { break };
        if !rest.starts_with(['>', ' ', '/', '\n', '\r', '\t']) || rest[..open].ends_with('/') { rest = &rest[open + 1..]; continue; }
        // Les « attributions » (« via Chrome ») n'apportent rien.
        let skip = rest[..open].contains("attribution");
        rest = &rest[open + 1..];
        let Some(end) = rest.find("</text>") else { break };
        let t = plain(&rest[..end]);
        if !t.is_empty() && !skip { found.push(t); }
        rest = &rest[end + 7..];
    }
    let mut it = found.into_iter();
    Some((it.next()?, it.next().unwrap_or_default()))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn texts() {
        let x = r#"<toast><visual><binding template="ToastGeneric"><text>Léa &amp; Tom</text><text/><text hint-wrap="1">On mange
 où ?</text><text placement="attribution">via X</text></binding></visual></toast>"#;
        assert_eq!(read(x), Some(("Léa & Tom".into(), "On mange où ?".into())));
        assert_eq!(read("<toast/>"), None);
        assert_eq!(read("<text>coupé"), None);
    }
}
