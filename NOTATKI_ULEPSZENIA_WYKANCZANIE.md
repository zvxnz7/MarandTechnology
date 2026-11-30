# Notatki: ulepszenia wykańczania

Ustalenia i zmiany wykańczania. Nierozwiązane punkty są oznaczone [ ].

- [x] W bibliotece receptur dodać wybór statusu: aktywne / nieaktywne. Status archiwalny ustalimy później.
- [x] W danych zlecenia zmienić etykietę „Wykończalnia” na „Wykańczalnia”.
- [x] W oknie „Ostatnia produkcja” dodać pole na notatkę dla wykańczalni.
- [x] Przy sekcji „Sztuki załadowane do zlecenia” dodać strzałkę wskazującą możliwość rozwinięcia.
- [x] Przy załadowanej recepturze dodać ikonkę otwierającą podgląd całej receptury.
- [x] Sekcję „Historia wykonań” w recepturze zrobić zwijaną i rozwijaną strzałką.
- [x] W oknie przyjęcia Enter prowadzi kolejno przez „Przyjęte wg wagi (kg)” → „Przyjęte sztuki” → gramaturę z belki → szerokość z belki → metry belek.
- [x] Przy wpisywaniu sztuk dodać możliwość powielenia tej samej wartości dla wielu belek, np. wpisać 300 mb i liczbę 7, aby dodać 7 osobnych belek po 300 mb.
- [x] Korekta specyfikacji wysyłkowej PM synchronizuje usunięte i dodane belki w powiązanej specyfikacji wykańczania, zachowując ręcznie wybrany podzbiór oraz historię przyjęć.
- [x] Pole „Powtórz ×” znajduje się bezpośrednio przy polu metrów, bez odsuwania na prawą stronę formularza.
- [x] Przy liczniku problemów na liście zleceń dodać dymek z typem i opisem otwartych problemów.
- [x] Przyjęcie z przycisku „DO POPRAWY” nie zapisuje odbioru; oznacza pierwotną partię, tworzy osobny wiersz „POPRAWKA” z tym samym PM i belkami oraz miejscem na nowy numer z farbiarni.
- [x] Sprzedaż surowej od razu tworzy pozycję w przyjęciach i rozliczeniach PM, bez kosztu wykończenia.
- [x] Korekta PM aktualizuje też zapisaną masę i liczbę sztuk w otwartych, jeszcze nieprzyjętych partiach wykańczania.
- [x] W „Rozliczeniach przyjęć” dodać filtrowanie pozycji według stanu: wszystkie, do rozliczenia, rozliczone, częściowo rozliczone, zmienione i sprzedaż surowej (PMS).
- [x] W górnym menu dodać zielony licznik nierozliczonych pozycji sprzedaży surowej (PMS).
- [x] W rozliczeniach ukryć tekst „Brak wcześniejszych porównywalnych przyjęć.”, aby nie zajmował miejsca.
- [x] Obok przycisku „Załaduj kalkulację” pokazywać datę wgrania kalkulacji.
- [x] W wyliczonej cenie usunąć porównanie z ceną teoretyczną. Cenę teoretyczną stosować wyłącznie jako wartość zastępczą, gdy brak bieżącego kosztu surowca. Pokazywać cenę aktualną, a pod nią cenę z ostatniego PW i średnią z ostatnich 12 miesięcy.
- [x] Wyróżnić cenę wyliczoną czarnym tłem i białym tekstem.
- [x] Zmieniać kolor ceny względem średniej z 12 miesięcy: zielony do poziomu średniej i poniżej, a od średniej do 10% powyżej płynnie przechodzić z zielonego w czerwony; powyżej 10% pozostawić czerwony. Porównywać ten sam symbol surowy, gramaturę, szerokość i jednostkę, niezależnie od koloru i wykańczalni. Puste historyczne ceny pomijać. Bez średniej porównywać z ostatnim PW, a bez historii zostawić neutralne czarne tło. Pokazywać różnicę po najechaniu.
- [x] Skrócić i powiększyć opisy pod ceną do „Ost. PW” i „Śr. 12 m”.
- [x] Dodać odstęp między tekstem zakładki rozliczeń a zielonym licznikiem PMS.
- [x] Naprawić zamykanie okna historii przyciskiem „X”.
- [ ] Rozbudować okno historii przyjęć w analizę z większą liczbą danych: data, nr zlecenia i PZ, kolor, wykańczalnia, ilość, cena surowca, koszt wykończenia i cena końcowa za jednostkę. Dopasowanie ma obejmować te same surowiec, gramaturę, szerokość i jednostkę, także przy innych kolorach i wykańczalniach.
- [x] W tabeli rozliczeń zmienić nagłówek „Koszt wykończenia zł/kg” na „Cena wyk. zł/kg”.
- [x] W tabeli rozliczeń skrócić nagłówek „Nr faktury / notatka” do „Nr f-ry/notatka”.
- [x] W tabeli rozliczeń zmienić nagłówek „Wykorzystane kg” na „Użyte kg”.
- [x] W tabeli rozliczeń zmienić nagłówek „Surowiec zł/kg” na „Surowa zł/kg”.
- [x] W tabeli rozliczeń zmienić nagłówek „Teoria zł/kg” na „K. teoretyczny” (bez „zł/kg”).
- [x] Pod polami cen zmienić opis „Excel” na „Koszt surowki” dla bieżącej ceny oraz „Koszt teoretyczny” dla ceny teoretycznej.
- [x] Usunąć przycisk „Zapisz roboczo”; automatycznie zapisywać edytowane dane z rozliczeń na bieżąco.
- [x] Przy sprzedaży surowej (PMS) nie liczyć ani nie wyświetlać ceny za mb; wyliczać jednostkową cenę za kg.
- [x] Ujednolicić pozycje lewego i górnego menu wykańczania: „Zlecenia/przyjęcia”, „Rozliczenie przyjęć”, zagubione/zniszczone, receptury i etykiety.
- [x] Pokazywać zielony licznik potencjalnych PMS do rozliczenia w obu menu.
- [x] Wyróżnić wyliczoną cenę sprzedaży surowej kolorem jasnoniebieskim, spójnym ze statusem PMS.
