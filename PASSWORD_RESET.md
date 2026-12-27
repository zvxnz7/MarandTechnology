# Reset hasła administratora pocztą

Funkcja jest dostępna po skonfigurowaniu poczty i adresu HTTPS programu.
Bez konfiguracji strona resetu informuje o konieczności kontaktu z administratorem serwera.

## Konfiguracja serwera

Informatyk ustawia poniższe zmienne środowiskowe dla procesu uruchamiającego MarandTech.
Wartości są przykładowe.

| Zmienna | Znaczenie |
| --- | --- |
| `MARAND_RESET_BASE_URL` | Adres programu przez HTTPS, np. `https://marand.firma.pl` |
| `MARAND_HTTPS` | Ustaw `1`, gdy program jest dostępny przez HTTPS |
| `MARAND_SMTP_HOST` | Nazwa serwera SMTP |
| `MARAND_SMTP_PORT` | Port, domyślnie 587 |
| `MARAND_SMTP_FROM` | Adres nadawcy, np. `marandtech@firma.pl` |
| `MARAND_SMTP_USER` | Login SMTP, jeżeli serwer wymaga uwierzytelniania |
| `MARAND_SMTP_PASSWORD` | Hasło SMTP, jeżeli serwer wymaga uwierzytelniania |
| `MARAND_SMTP_SECURE` | Ustaw `1` dla TLS od początku połączenia, np. port 465. Domyślnie port 465 używa TLS, pozostałe porty wymagają STARTTLS |
| `MARAND_SMTP_SERVERNAME` | Opcjonalna nazwa z certyfikatu TLS, gdy różni się od hosta SMTP |

Serwer poczty musi obsługiwać TLS oraz AUTH PLAIN lub LOGIN, jeśli wymaga logowania.
Można użyć firmowego przekaźnika SMTP z TLS. Obsługa OAuth nie jest włączona.
Certyfikaty TLS muszą być zaufane przez Node.js.
Nie zapisuj hasła SMTP w repozytorium ani w dokumentacji. Skonfiguruj je w chronionym
środowisku konta uruchamiającego usługę i uruchom program ponownie.

Jeżeli aplikacja działa przez serwer proxy, ustaw na nim HTTPS i przekazywanie ruchu
do aplikacji. Adres w wiadomości musi być osiągalny z urządzeń administratorów.

## Adres administratora

Zalogowany administrator otwiera Ustawienia → Użytkownicy i dostęp, wybiera swoje
konto i rozwija E-mail do resetowania hasła. Wpisuje swój sprawdzony adres służbowy.
Tę czynność należy wykonać przed utratą dostępu.

Na stronie logowania wybiera Nie pamiętam hasła administratora i podaje login.
Link jest ważny 20 minut i działa raz. Zmiana hasła wylogowuje dotychczasowe sesje.
Jeżeli wysyłka nie działa, informatyk powinien sprawdzić konfigurację SMTP i logi usługi.
Awaryjnie pozostaje dostęp do serwera i polecenie `node manage.js add-user --login LOGIN --name NAZWA --role admin`.
