//! Ce que montre le statut Discord : la page ouverte, jamais le nom d'un bot.
pub fn activity(hash: &str) -> &'static str {
    match hash.trim_start_matches("#/").split(['/', '?']).next().unwrap_or("") {
        "bot" => "Règle un bot",
        "bots" => "Regarde ses bots",
        "servers" => "Regarde les serveurs",
        "live" => "Regarde qui est en ligne",
        "errors" => "Vérifie les erreurs",
        "blacklist" => "Gère la blacklist",
        "files" => "Range les fichiers",
        "sales" => "Regarde les ventes",
        "manager" => "Règle le manager",
        "monitor" => "Surveille les performances",
        "audit" => "Relit l’historique",
        "account" => "Sur son compte",
        "app" => "Dans les réglages",
        _ => "À l’accueil",
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn pages() {
        assert_eq!(activity("#/bot/12/reglages/99"), "Règle un bot");
        assert_eq!(activity("#/sales"), "Regarde les ventes");
        assert_eq!(activity(""), "À l’accueil");
    }
}
