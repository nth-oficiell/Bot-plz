//! Ce que l'île montre du PC : micro, caméra, batterie, plein écran.
use super::*;
use windows::Win32::{System::{Power::*, Registry::*}, UI::{Input::KeyboardAndMouse::*, Shell::*}};

fn number(k: HKEY, name: PCWSTR) -> Option<u64> {
    let (mut v, mut n) = (0u64, 8u32);
    unsafe { RegQueryValueExW(k, name, None, None, Some(&mut v as *mut u64 as *mut u8), Some(&mut n)) }.is_ok().then_some(v)
}
fn any(path: &str, deep: bool) -> bool {
    unsafe {
        let mut k = HKEY::default();
        if RegOpenKeyExW(HKEY_CURRENT_USER, &HSTRING::from(path), None, KEY_READ, &mut k).is_err() { return false; }
        let mut i = 0;
        let mut yes = false;
        loop {
            let mut name = [0u16; 512];
            let mut n = name.len() as u32;
            if RegEnumKeyExW(k, i, Some(windows::core::PWSTR(name.as_mut_ptr())), &mut n, None, None, None, None).is_err() { break; }
            i += 1;
            let sub = format!("{path}\\{}", String::from_utf16_lossy(&name[..n as usize]));
            if deep && sub.ends_with("\\NonPackaged") { yes |= any(&sub, false); continue; }
            let mut s = HKEY::default();
            if RegOpenKeyExW(HKEY_CURRENT_USER, &HSTRING::from(sub), None, KEY_READ, &mut s).is_ok() {
                yes |= number(s, w!("LastUsedTimeStart")).unwrap_or(0) > 0 && number(s, w!("LastUsedTimeStop")) == Some(0);
                let _ = RegCloseKey(s);
            }
        }
        let _ = RegCloseKey(k);
        yes
    }
}
const STORE: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\";
pub fn mic() -> bool { any(&format!("{STORE}microphone"), true) }
pub fn camera() -> bool { any(&format!("{STORE}webcam"), true) }

/// (pourcentage, branché). Rien sur un PC sans batterie.
pub fn battery() -> Option<(u8, bool)> {
    let mut s = SYSTEM_POWER_STATUS::default();
    unsafe { GetSystemPowerStatus(&mut s).ok()?; }
    (s.BatteryFlag & 128 == 0 && s.BatteryLifePercent <= 100).then_some((s.BatteryLifePercent, s.ACLineStatus == 1))
}
pub fn full_screen() -> bool {
    matches!(unsafe { SHQueryUserNotificationState() }, Ok(QUNS_BUSY | QUNS_RUNNING_D3D_FULL_SCREEN | QUNS_PRESENTATION_MODE))
}
pub fn idle_seconds() -> u32 {
    let mut i = LASTINPUTINFO { cbSize: size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
    unsafe { if GetLastInputInfo(&mut i).as_bool() { windows::Win32::System::SystemInformation::GetTickCount().wrapping_sub(i.dwTime) / 1000 } else { 0 } }
}
