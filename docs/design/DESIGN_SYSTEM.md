# Awaaz Business — Design System

Source of inspiration: `docs/design/dribbble_reference.png` (Dribbble shot 49958060, a language-learning dashboard).
We adapt its *visual language*, not its layout or content.

## 1. What the reference does (analysis)

| Aspect | Observation in the reference | Adaptation for Awaaz |
|---|---|---|
| Canvas | Cool light-grey page (~#E6E7EA) with one large rounded app frame (~#F1F2F4) | Same two-layer background: `--canvas` and `--frame` |
| Surfaces | Pure white cards, nested on off-white panels, very soft shadow | White cards for records, invoices, summary tiles |
| Accent | Single saturated orange (~#FF9F1C) used for the hero card and highlights | Orange = *the voice*: microphone button, live status, "ready to confirm" |
| Strong colour | Near-black (#111) for the active nav item, primary buttons, dark pills | Black = Confirm / primary action; orange stays reserved for voice |
| Neutrals | Mid greys for secondary text, light grey for inactive pills | Same scale for labels, history, disabled |
| Shape | Large radii (~28–32 px panels, full pills for buttons, tabs and stat chips) | `--r-panel: 28px`, `--r-card: 20px`, `--r-pill: 999px` |
| Typography | Light/regular grotesk, very large thin numerals ("12", "82.6%", "16.5") with small grey units beside them | Big thin numerals for money (Rs) and counts; native-script labels beside them |
| Patterns | Diagonal hatched fills for "best / projected / pending" states | Hatching marks *pending* (unconfirmed action, unpaid portion of an invoice) |
| Navigation | Left column: profile card, nav list with a black circular active icon, sign-out at the bottom | Desktop: same left rail with icons and short native labels. Phone: bottom tab bar |
| Controls | Segmented pill tabs, circular icon buttons (↗, bell, +, download) | Segmented tabs for Today/Week; circular icon buttons for secondary actions |
| Hierarchy | Greeting in a very large heading, sub-line in grey above it | Large greeting with the business name in the owner's script |

## 2. Tokens

```
--canvas:        #E7E8EB   page background
--frame:         #F2F3F5   app frame / panels
--surface:       #FFFFFF   cards
--surface-muted: #F7F7F8   inset areas inside cards
--ink:           #111111   primary text, primary buttons
--ink-2:         #4B4F57   body text
--ink-3:         #8A8F98   secondary labels (≥ 4.5:1 on white checked for body sizes)
--line:          #E3E4E8   dividers
--accent:        #FF9500   voice / live (text on it is #111 for contrast)
--accent-soft:   #FFE7C2   accent tint (badges, "+12%" style chips)
--success:       #1F9D55   paid, done
--warning:       #B86E00   partly paid (darker orange for text contrast)
--danger:        #D93636   unpaid overdue, errors, cancel
--r-panel: 28px  --r-card: 20px  --r-pill: 999px
--shadow-card: 0 1px 2px rgba(17,17,17,.04), 0 8px 24px rgba(17,17,17,.04)
spacing scale: 4, 8, 12, 16, 20, 24, 32, 40, 56
```

## 3. Typography

* Latin UI (customer portal, numerals): **Inter**, weights 300 (big numerals), 400, 500.
* Arabic-script languages (Urdu, Punjabi-Shahmukhi, Pashto, Balochi, Sindhi, Saraiki): **Noto Nastaliq Urdu** for headings and **Noto Naskh Arabic** for compact labels (Nastaliq is tall, so it is not used in dense tables). `dir="rtl"` on the owner interface for these languages.
* Numbers are always shown with Western digits plus a "Rs" prefix: owners read numbers more easily than words, and it keeps amounts unambiguous.

## 4. Components (built once, reused everywhere)

`AppShell` (rail/bottom bar), `Card`, `StatTile` (big thin numeral + unit + label), `Pill`/`SegmentedTabs`, `IconButton`,
`MicButton` (large orange circle, states: idle / listening / uploading / understanding / ready / error),
`CommandStatusStepper` (listening → understanding → ready to confirm → done),
`ConfirmationSheet` (transcript, action rows with icons and numbers, large black Confirm, outline Cancel, expiry countdown),
`ChoiceList` (ambiguous customer: pick one or "add new"), `CommandHistoryItem`, `InvoiceCard`, `StatusBadge` (paid/partly/unpaid),
`EmptyState`, `Skeleton`, `Toast`, `LanguagePicker` (each language in its own script).

## 5. Voice-first rules for the owner screens

1. The owner never needs to type. Every owner flow can be completed by the mic button plus tapping Confirm, Cancel or a choice.
2. Labels are 1–2 words in the owner's language and always come with an icon.
3. One primary action per screen. The mic is always reachable (fixed at the bottom on phones).
4. Customer screens (portal) use a separate, simpler layout in the customer's chosen display language.
