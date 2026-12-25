//! La musique en cours, avec les commandes de Windows (Spotify, navigateur…).
use std::{sync::mpsc, time::Duration};
use windows::{Media::Control::*, Storage::Streams::*};

#[derive(Clone, Default, PartialEq)]
pub struct Song { pub title: String, pub artist: String, pub playing: bool, pub cover: Vec<u8> }
#[derive(Clone, Copy)]
pub enum Do { Prev, Toggle, Next }

fn cover(p: &GlobalSystemMediaTransportControlsSessionMediaProperties) -> windows::core::Result<Vec<u8>> {
    let s = p.Thumbnail()?.OpenReadAsync()?.join()?;
    let n = s.Size()?.min(4 << 20) as u32;
    let r = DataReader::CreateDataReader(&s.GetInputStreamAt(0)?)?;
    let got = r.LoadAsync(n)?.join()?;
    let mut b = vec![0; got as usize];
    r.ReadBytes(&mut b)?;
    Ok(b)
}

pub fn run(tell: impl Fn(Option<Song>) + Send + 'static) -> mpsc::Sender<Do> {
    let (tx, rx) = mpsc::channel::<Do>();
    std::thread::spawn(move || {
        unsafe { let _ = windows::Win32::System::WinRT::RoInitialize(windows::Win32::System::WinRT::RO_INIT_MULTITHREADED); }
        let Some(m) = GlobalSystemMediaTransportControlsSessionManager::RequestAsync().ok().and_then(|a| a.join().ok()) else { return };
        let mut last: Option<Song> = None;
        loop {
            let act = rx.recv_timeout(Duration::from_millis(900));
            if matches!(act, Err(mpsc::RecvTimeoutError::Disconnected)) { return; }
            let session = m.GetCurrentSession().ok();
            if let (Some(s), Ok(a)) = (&session, act) {
                let r = match a { Do::Prev => s.TrySkipPreviousAsync(), Do::Toggle => s.TryTogglePlayPauseAsync(), Do::Next => s.TrySkipNextAsync() };
                if let Ok(r) = r { let _ = r.join(); }
            }
            let song = session.and_then(|s| {
                let p = s.TryGetMediaPropertiesAsync().ok()?.join().ok()?;
                let title = p.Title().ok()?.to_string();
                if title.is_empty() { return None; }
                let artist = p.Artist().map(|a| a.to_string()).unwrap_or_default();
                let playing = s.GetPlaybackInfo().and_then(|i| i.PlaybackStatus()).is_ok_and(|x| x == GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing);
                let old = last.as_ref().filter(|o| o.title == title && o.artist == artist && !o.cover.is_empty());
                let cover = match old { Some(o) => o.cover.clone(), None => cover(&p).unwrap_or_default() };
                Some(Song { title, artist, playing, cover })
            });
            if song != last { last = song.clone(); tell(song); }
        }
    });
    tx
}
