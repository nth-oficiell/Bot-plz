//! Les notifs des autres applis, pour l'île. Lues dans la base de Windows sur ce PC : rien n'est envoyé ni gardé.
use super::*;
use rusqlite::{Connection, OpenFlags};
use std::time::Duration;

fn stamp(p: &std::path::Path) -> (u64, Option<std::time::SystemTime>) { std::fs::metadata(p).map(|m| (m.len(), m.modified().ok())).unwrap_or_default() }

pub fn run(tell: impl Fn(String, String) + Send + 'static, on: impl Fn() -> bool + Send + 'static) {
    std::thread::spawn(move || {
        let Some(dir) = std::env::var_os("LOCALAPPDATA").map(|d| PathBuf::from(d).join("Microsoft\\Windows\\Notifications")) else { return };
        let (db, wal) = (dir.join("wpndatabase.db"), dir.join("wpndatabase.db-wal"));
        let copy = std::env::temp_dir().join(format!("glow-notifs-{}.db", std::process::id()));
        let copy_wal = PathBuf::from(format!("{}-wal", copy.display()));
        let copy_shm = PathBuf::from(format!("{}-shm", copy.display()));
        let mut seen = Default::default();
        let mut last: Option<i64> = None;
        loop {
            std::thread::sleep(Duration::from_millis(1500));
            if !on() { last = None; seen = Default::default(); continue; }
            let now = (stamp(&db), stamp(&wal));
            if now == seen { continue; }
            // Une copie : la base de Windows n'est jamais ouverte par nous, donc jamais bloquée.
            let r = (|| -> Option<Vec<(i64, String)>> {
                std::fs::copy(&db, &copy).ok()?;
                let _ = std::fs::copy(&wal, &copy_wal);
                let c = Connection::open_with_flags(&copy, OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_NO_MUTEX).ok()?;
                let from = match last { Some(n) => n, None => c.query_row("SELECT IFNULL(MAX(Id),0) FROM Notification", [], |r| r.get(0)).ok()? };
                last = Some(from);
                let mut q = c.prepare("SELECT n.Id, CAST(n.Payload AS TEXT), IFNULL(h.PrimaryId,'') FROM Notification n LEFT JOIN NotificationHandler h ON h.RecordId = n.HandlerId WHERE n.Type = 'toast' AND n.Id > ?1 ORDER BY n.Id LIMIT 5").ok()?;
                let rows = q.query_map([from], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?))).ok()?;
                // Nos propres alertes sont déjà dans l'île.
                let mut out = vec![];
                for (id, text, who) in rows.flatten() { last = last.max(Some(id)); if !who.contains("Glow Bots") { out.push((id, text)); } }
                Some(out)
            })();
            for f in [&copy, &copy_wal, &copy_shm] { let _ = std::fs::remove_file(f); }
            let Some(list) = r else { continue };
            seen = now;
            for (_, xml) in list { if let Some((a, b)) = crate::app::toast::read(&xml) { tell(a, b); } }
        }
    });
}
