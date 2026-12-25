# MARANDTECH AI

Moduł jest dostępny z menu MARANDTECH AI. Rozmowy są zapisywane w bazie programu i widoczne wyłącznie dla ich autora.

## Konfiguracja

Na serwerze Windows uruchom jako administrator plik tools/SET_OPENAI_API_KEY.cmd. Wklej klucz projektu OpenAI API w ukrytym polu. Klucz zostanie zaszyfrowany przez Windows DPAPI i zapisany w katalogu danych z ograniczonym dostępem. Następnie zatrzymaj i uruchom program ponownie. Dla instalacji serwerowej służą do tego STOP_SERVER.cmd i START_SERVER.cmd w katalogu administracja.

Alternatywnie ustaw zmienną środowiskową OPENAI_API_KEY dla procesu uruchamiającego aplikację. Zapisany klucz DPAPI ma pierwszeństwo przed zmienną środowiskową. Moduł wysyła wszystkie pytania do modelu GPT-6 Luna (identyfikator API gpt-6-luna). Nie stosuje automatycznego przełączania na inny model.

Klucz utwórz w panelu OpenAI Platform w projekcie z aktywnym rozliczaniem API. Dostęp do ChatGPT nie zapewnia klucza API. Nie przesyłaj klucza w wiadomościach ani nie zapisuj go w repozytorium. Sam zapis klucza nie sprawdza jego uprawnień ani rozliczeń. Po restarcie sprawdź odpowiedź w zakładce MARANDTECH AI.

Wywołania API są rozliczane przez dostawcę. Pytania, historia rozmowy oraz pasujące materiały firmowe są przesyłane do usługi AI podczas wysyłania pytania. Wyszukiwanie internetowe jest opcjonalne.

## Wiedza

Technolog, zatwierdzający i administrator mogą zapisać materiał we wspólnej bazie, dodać plik lub oznaczyć wiadomość jako wiedzę. Materiały są przechowywane w bazie SQLite i dobierane do pytania według słów. Rozmowa może służyć do przygotowania szkicu maila. Moduł nie wysyła wiadomości do klientów.

Obsługiwane załączniki to PDF, PNG, JPG, WebP, TXT, MD i CSV, do 2 MB. Odpowiedzi wymagają weryfikacji technicznej przez pracownika.
