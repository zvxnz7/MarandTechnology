# MARANDTECH AI

Moduł jest dostępny z menu MARANDTECH AI. Rozmowy są zapisywane w bazie programu i widoczne wyłącznie dla ich autora.

## Konfiguracja

Na serwerze programu ustaw zmienną środowiskową OPENAI_API_KEY dla procesu uruchamiającego aplikację. Klucz nie jest przechowywany w kodzie ani wyświetlany użytkownikom. Po zmianie konfiguracji uruchom usługę ponownie. Opcjonalna zmienna MARAND_AI_MODEL pozwala zmienić model, domyślnie gpt-4.1.

Wywołania API są rozliczane przez dostawcę. Pytania, historia rozmowy oraz pasujące materiały firmowe są przesyłane do usługi AI podczas wysyłania pytania. Wyszukiwanie internetowe jest opcjonalne.

## Wiedza

Technolog, zatwierdzający i administrator mogą zapisać materiał we wspólnej bazie, dodać plik lub oznaczyć wiadomość jako wiedzę. Materiały są przechowywane w bazie SQLite i dobierane do pytania według słów. Rozmowa może służyć do przygotowania szkicu maila. Moduł nie wysyła wiadomości do klientów.

Obsługiwane załączniki to PDF, PNG, JPG, WebP, TXT, MD i CSV, do 2 MB. Odpowiedzi wymagają weryfikacji technicznej przez pracownika.
