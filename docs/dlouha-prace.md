# Dlouhá práce v jedné session

Kdy číst: před balíkem práce o víc krocích a po každém automatickém shrnutí konverzace.

Uživatel chce delší úkoly v jedné session, ne sekání na malé části, které by musel ručně spouštět.
U počítače je, ale dívá se na něj jen občas. Kontextové okno se proto smí zaplnit: Claude Code
konverzaci sám shrne (autocompact) a pokračuje se dál. Práce musí být vedená tak, aby shrnutí nic
neztratilo — **co není na disku, jako by nebylo**.

## Výjimka z globálních pravidel

V tomhle projektu **neplatí** doporučení nové session podle zaplnění kontextu (globální `CLAUDE.md`,
oddíl *Konec každé odpovědi*, a `pravidla\dalsi-krok.md`). Zaplněné okno není důvod končit,
zkracovat práci ani nabízet `/konec`. Okno je tu menší, než s jakým počítá globální pravidlo (kdy se
shrnuje, ukáže a změní příkaz `/autocompact`); vlastní odhad zaplnění bývá podhodnocený, nerozhodovat podle
něj. `/konec` spouští uživatel, když chce skončit.

## Jak pracovat

- **Dojet celý balík.** Po dílčím kroku odpověď nekončit, pokračovat dalším bodem. Zastavit se jen
  u toho, co je v oddílu [Kdy se zastavit](#kdy-se-zastavit).
- **Rozdělaná práce v `postup.md`.** Před začátkem balíku tam vypsat body (co, stav, kde je
  výsledek). Stav přepsat **hned po každém bodu**, ne až na konci balíku; u rozdělaného bodu napsat
  i to, co přesně zbývá. Hotový balík z oddílu smazat a výsledek promítnout do „Kde jsme".
- **Odpovědi a rozhodnutí uživatele** zapsat hned po odpovědi, dřív než se podle nich začne pracovat.
- **Nálezy revizí, měření a jiné delší mezivýsledky** uložit do souboru v `_interni/rozdelane/`
  (mimo git) dřív, než se začnou zpracovávat, a odkaz dát do Rozdělané práce. Po dokončení balíku
  smazat.
- **Malé uzavřené commity.** Ucelená část, která prošla postupem z [`kod.md`](kod.md), se commitne
  hned. Commit není nasazení.
- **Šetřit místem:** velké soubory číst po částech, z dlouhých výpisů jen konec, rozsáhlé
  procházení kódu zadat pomocnému agentovi, který vrátí jen závěr.

## Po shrnutí konverzace

Připomínku se stavem gitu vypíše sám hook `SessionStart` s podmínkou `compact`
(`.claude/settings.local.json`, mimo git, v každé pracovní složce zvlášť). Pak:

1. přečíst `postup.md` po značku konce povinné části;
2. porovnat ho s gitem a soubory na disku — při rozporu platí disk a `postup.md` se opraví;
3. znovu přečíst dokumenty, podle kterých se právě pracuje; shrnutí je nenahrazuje;
4. pokračovat prvním nehotovým bodem. Souhlas, který není zapsaný v `postup.md` ani výslovně ve
   shrnutí, neplatí — zeptat se znovu.

## Kdy se zastavit

Otázka ve výběrovém okně práci zastaví, dokud uživatel neodpoví — to je v pořádku. Zastavit se:

- u rozhodnutí, které patří uživateli (chyba, nebo záměr; podoba; hratelnost), pokud k němu nedal
  jinou instrukci;
- před nasazením (`git push`) a jiným nevratným krokem;
- před balancem Party Survivors (zpětná vazba k hratelnosti, viz `games/party-survivors/CLAUDE.md`);
- u změn vzhledu — jdou po kolech, viz [Vzhled po kolech](kod.md#vzhled-po-kolech);
- když je hotový celý domluvený balík.

Otázky, o kterých se ví předem, položit na začátku balíku najednou, ať pak práce běží bez přerušení.
