/* The handbook, in one place.

   The same text lives in the shared Google Sheet the yard uses to ask for
   changes; this is the copy that ships with the app, so the answer to "how does
   this screen work" is on the screen rather than in a tab nobody has open.

   Keep the two in step when something changes — the sheet is where requests go
   in, this is where the answer comes out. */

export interface Guide {
  /* Which screen this belongs to, and the nav id it matches so the handbook can
     open on whatever you are looking at. */
  screen: string;
  nav?: string;
  part: string;
  what: string;
  note?: string;
}

export interface Fn {
  name: string;
  where: string;
  what: string;
}

export interface Rule {
  title: string;
  what: string;
  why: string;
}

export const GUIDES: Guide[] = [
  {
    screen: "Signing in",
    part: "Admin PIN keypad",
    what: "Four digits on the keypad. Super admins and admins only — a driver's PIN opens the driver portal, from the link under the keypad.",
    note: "A refresh is not a sign-out.",
  },
  {
    screen: "Dashboard",
    nav: "dashboard",
    part: "Today / week / month",
    what: "Orders, revenue, average order, lines moved, on the road, unpaid. The period buttons change all of them together.",
    note: "Revenue counts what was placed in the period, not what was paid.",
  },
  {
    screen: "Dashboard",
    nav: "dashboard",
    part: "Product movement",
    what: "What left the yard, by quantity or revenue, filtered by category.",
    note: "Bars compare within a unit — a tonne is not a cubic metre, so they are never mixed.",
  },
  {
    screen: "Dashboard",
    nav: "dashboard",
    part: "Stock to watch",
    what: "On-hand against what moved, with days of cover.",
    note: "Only lists products someone actually counts.",
  },
  {
    screen: "Dashboard",
    nav: "dashboard",
    part: "Needs attention",
    what: "Account orders with no billing relationship, addresses with no suburb, failed payments, stop-credit orders still open, splits waiting on a truck.",
    note: "Click a row to see the orders behind the count, and an order to open it.",
  },
  {
    screen: "Dispatch board",
    nav: "board",
    part: "Kanban lanes",
    what: "On hold, confirmed & preparing, loading, en route, delivered. Drag a card to move the order.",
    note: "Taking an order confirms it, so there is no separate Requested column — an order the customer raised through the portal lands in the same lane with a flag on it until someone looks.",
  },
  {
    screen: "Dispatch board",
    nav: "board",
    part: "Folded stages",
    what: "An empty stage folds to a narrow strip so the busy ones get the width. Click the strip to open it, or the chevron on a stage header to fold it. A card dropped on a strip opens that stage.",
    note: "A stage folded by hand stays folded until it is opened again, even when cards arrive; the count on the strip still updates. Remembered per browser.",
  },
  {
    screen: "Orders",
    nav: "orders",
    part: "The list",
    what: "Every order, newest first, 100 to a page, with the goods and the notes on each one. Search covers order number, customer, delivery address, PO and any contact phone.",
    note: "Sort by when it was placed or by when it is due. The trash icon at the end of a row deletes an order.",
  },
  {
    screen: "Orders",
    nav: "orders",
    part: "Master and split",
    what: "A split order shows as MO — ORD-xxxx. The master holds no line items: the splits are the order.",
  },
  {
    screen: "New order",
    nav: "neworder",
    part: "Picking products",
    what: "Search or tap a category, then tap a card to add it. Type the amount straight onto the card, or type it into the search — \"0.5*white brick\" and Enter loads half a tonne of it.",
    note: "A product already in the order shows the quantity over its photo, and that figure can be typed over.",
  },
  {
    screen: "New order",
    nav: "neworder",
    part: "The cart",
    what: "Stays on screen while you scroll the catalogue, so you can see what is already in the order without scrolling back. In a split-screen window it sits above the catalogue instead.",
  },
  {
    screen: "New order",
    nav: "neworder",
    part: "Splitting",
    what: "Split this order turns one order into several deliveries. Tap a letter in the cart to move a line across.",
  },
  {
    screen: "New order",
    nav: "neworder",
    part: "Yard sale",
    what: "Counter mode. No delivery or address. One customer field: pick a record and the sale goes under it, or type a name and it prints on the docket with no record made. Leave it blank for a plain walk-in.",
  },
  {
    screen: "Customers",
    nav: "customers",
    part: "The list",
    what: "Everyone, 100 at a time. Search reaches the whole book.",
  },
  {
    screen: "Customers",
    nav: "customers",
    part: "Two separate things",
    what: "Who they are (a person or a company) and how they settle (prepaid, C.O.D, a card on file, or an account with terms and a limit). There is one price list.",
    note: "Only a company can be put on account, and only by someone with \"Can open accounts\" switched on under Team. A person can have several contacts.",
  },
  {
    screen: "Customers",
    nav: "customers",
    part: "Trading as",
    what: "A company's trading name, when it differs from the one on the invoice. Searching by it finds them on the Customers screen and on an order.",
  },
  {
    screen: "Customers",
    nav: "customers",
    part: "Requires a purchase order",
    what: "Switch it on for a company that refuses invoices without a PO. Create order then stops and asks for one — type it, or choose \"No PO this time\" for the odd order.",
  },
  {
    screen: "Customers",
    nav: "customers",
    part: "The intake form",
    what: "#/intake is a public page where a new customer picks a language and answers three short screens: who they are, whether they order as themselves or a business (the business name and ABN are only asked if so), and where deliveries go. They are handed a short code. Type the code into Add a customer and the form fills itself in; forms filled in and not yet used are listed there too.",
    note: "Open it on the counter tablet, or copy the link from Add a customer and text it to someone ordering over the phone. The Code button in the top bar takes the code from any screen and opens a new order with Add a customer already filled in.",
  },
  {
    screen: "New order",
    nav: "neworder",
    part: "A customer who is not on file",
    what: "New beside the customer search adds them without leaving the order. Their details come first — who to call, the business if there is one, the address — and whether they are a person or a company is chosen at the end, so switching loses nothing.",
    note: "The order starts on nobody — it no longer keeps whoever the last one was for.",
  },
  {
    screen: "Customers",
    nav: "customers",
    part: "Delivery addresses",
    what: "Every address an order has been delivered to is saved here, and the six most recent are offered on a new order. Labels and streets are editable.",
    note: "Naming an address keeps it. Only unnamed ones the app captured itself are dropped past six.",
  },
  {
    screen: "Customers",
    nav: "customers",
    part: "Statements",
    what: "Open an account and print a statement for any month.",
    note: "Ageing counts every unpaid order on the account, not just that month's.",
  },
  {
    screen: "Customers",
    nav: "customers",
    part: "Portal",
    what: "Account customers sign in with a PIN. Enable per customer, or for all account customers at once.",
    note: "Orders they raise land on the dispatch board as Requested.",
  },
  {
    screen: "Products",
    nav: "products",
    part: "Catalogue",
    what: "Cards with photos, four across. Click one to edit.",
    note: "The Table view is better for a stocktake.",
  },
  {
    screen: "Products",
    nav: "products",
    part: "Photos",
    what: "Upload a file in the product editor — PNG, JPG, WEBP, GIF or AVIF up to 10MB.",
    note: "No photo shows a placeholder.",
  },
  {
    screen: "Products",
    nav: "products",
    part: "Specials",
    what: "Percent or amount off, across all products, a category, or a chosen few, with a date range.",
  },
  {
    screen: "Payments",
    nav: "payments",
    part: "MYOB",
    what: "Push finished orders to MYOB as an order or an invoice.",
    note: "Settings holds the description, date, account, job and tax defaults.",
  },
  {
    screen: "Suburbs",
    nav: "suburbs",
    part: "Delivery zones",
    what: "Name, postcode, state, delivery fee. The fee on an order comes from here.",
    note: "A suburb with no fee blocks orders to it until one is set.",
  },
  {
    screen: "Settings",
    nav: "settings",
    part: "Business and payment",
    what: "What prints on invoices and statements, payment settings, fuel surcharge, integrations, email and MYOB.",
  },
  {
    screen: "Reports",
    nav: "reports",
    part: "Item movement",
    what: "What has gone out against what is still booked to go, by product. Filter any report to a single item.",
    note: "Still to go counts every undelivered order booked for today or later, however far ahead — it is the reorder list.",
  },
  {
    screen: "Every screen",
    part: "Split screen",
    what: "The app works in half a monitor. The navigation folds to icons, the top bar drops its labels, and the wide lists shed the columns you can read off the order itself.",
    note: "The goods and the notes stay, because those are what the list is for.",
  },
  {
    screen: "New order",
    nav: "neworder",
    part: "Variants",
    what: "A product with sizes or grades asks which one when it is added. The line carries the variant name and its own price.",
    note: "Variants are set up on the product, under Products.",
  },
  {
    screen: "New order",
    nav: "neworder",
    part: "Last orders",
    what: "Under the cart, the customer's last three orders with what was on them. 'Add these lines to this order' puts the same items in the cart.",
  },
  {
    screen: "New order",
    nav: "neworder",
    part: "Street suggestions",
    what: "Type three letters of a street and matching Victorian streets are offered under the yard's own suburbs and saved addresses, spelling corrected. Pick one and the suburb is set from the rate list.",
    note: "A street in a suburb the yard does not deliver to fills the street and says so — add the suburb under Suburbs first.",
  },
  {
    screen: "Customers",
    nav: "customers",
    part: "Agreed rates",
    what: "A price per product for this customer, used on orders, quotes and the portal ahead of the list price and any special. A delivery fee override replaces the suburb fee on every delivery.",
    note: "A quoted price still wins over an agreed rate.",
  },
  {
    screen: "Customers",
    nav: "customers",
    part: "Email the invoice when finished",
    what: "On, the invoice emails itself to the accounts contact when the order is delivered or picked up. The order panel also has 'Email invoice' for any order.",
    note: "Needs the Resend sender set up on the send-invoice function, and the Invoice email switched on under Settings › Emails.",
  },
  {
    screen: "Products",
    nav: "products",
    part: "Portal visibility",
    what: "Each product and each category has a 'Show in the customer portal' switch. Categories expand to list their products.",
    note: "A hidden category hides every product in it, whatever the product's own switch says.",
  },
  {
    screen: "Every screen",
    part: "Import and export",
    what: "Customers, products and suburbs each export to CSV and import back.",
    note: "The export is the template the importer reads.",
  },
];

export const FUNCTION_GROUPS: { group: string; items: Fn[] }[] = [
  {
    group: "Taking an order",
    items: [
      { name: "Create order", where: "New order", what: "Delivery or pickup, one or many deliveries, any number of lines." },
      {
        name: "Split an order",
        where: "New order › Split this order",
        what: "One order, several deliveries, each with its own address, date and truck.",
      },
      {
        name: "Yard sale / counter sale",
        where: "Top bar › Yard sale",
        what: "Counter sale with no delivery. The customer field takes a record or just a name for the docket.",
      },
      { name: "Order adjustment", where: "New order, step 2", what: "Discount or amendment, as a percent or an amount. Called an amendment, not a surcharge — the fuel and card surcharges are different things." },
      { name: "Typed quantities", where: "New order · Orders › Items", what: "Type the amount on a product card, in the cart, or as \"0.5*sand\" in the search. A third of a metre is a real order and is taken as typed." },
      { name: "Merge two customer records", where: "Customers › open one › Merge", what: "Pick the duplicate and which of the two survives. Orders, quotes, payments, statements, credit, contacts and saved addresses all move to the kept record; the other is archived with a note of where it went. The kept record keeps its account number, tier and terms." },
      { name: "Create a customer mid-order", where: "New order › New", what: "Adds a customer without leaving the order, and puts them straight on it." },
      { name: "Quote mode", where: "New order › Quote tab", what: "The third tab beside Standard and Yard sale. Same screen, but the button at the end is Save quote: nothing is booked or charged, the number is QTE- rather than ORD-, and the quote stands for 30 days (Settings › Quotes) and prints as valid for that long. Quotes never appear on the board, the Orders list or a statement." },
      { name: "Quotes", where: "Quotes (sidebar)", what: "Every quote written up, newest first, in the same list format as Orders. Search by number, customer or PO; narrow to the ones still standing. New quote opens the New order screen in quote mode. Open a quote to print it, mark it sent or accepted, decline it, or use it for an order — which asks for the date and time on the way." },
      { name: "Quotes on the customer", where: "Customers › Quotes", what: "The same list and actions, kept to one customer." },
      { name: "Use a quote for an order", where: "Customers › Quotes › Use for an order", what: "Puts the quote back on the New order screen at the quoted prices. The order is created through the same checks as any other, and the quote records which order it became." },
      { name: "Variants on a line", where: "New order › product card", what: "A product set up with variants asks which one on the way into the cart. Each variant has its own price, and the invoice, run sheet and portal all name it." },
      { name: "Repeat the last order", where: "New order › Last orders", what: "The customer's three most recent orders, under the cart, with one button to put the same lines on the new order." },
      { name: "Street suggestions", where: "New order › address", what: "Google's Victorian street matches, spelling corrected, in the same dropdown as the yard's own suburbs and saved addresses. Nothing is looked up until three characters are typed." },
      { name: "Order over stop credit", where: "New order, customer card", what: "Takes the order anyway and writes the override into the order notes, so it reads as a decision." },
      { name: "Dispatch board", where: "Dispatch board", what: "Drag orders between stages; assign truck and driver." },
      { name: "Delivery photos (POD)", where: "Driver portal", what: "Driver marks delivered and attaches a photo." },
      { name: "Delete an order", where: "Orders list · order panel", what: "Hides it everywhere and keeps the record, so anything printed or sent to MYOB still reads. A master takes its deliveries with it." },
    ],
  },
  {
    group: "Paperwork",
    items: [
      {
        name: "Tax invoice",
        where: "Orders › Print receipt",
        what: "Prints in the yard's invoice format through the browser print dialogue.",
      },
      {
        name: "Split invoices",
        where: "Orders › Print receipt",
        what: "One sheet per delivery, or all deliveries combined on one.",
      },
      {
        name: "Run sheet",
        where: "Orders › Run sheet",
        what: "The paper that goes on the truck: goods with a box to tick, the address in large type, the phones, and the delivery notes. No prices. One sheet per drop.",
      },
      {
        name: "Account statement",
        where: "Customers › Statement",
        what: "Any month, in the yard's statement format, with ageing across the whole account.",
      },
    ],
  },
  {
    group: "Money",
    items: [
      { name: "MYOB push", where: "Orders › Send to MYOB", what: "Sends an order or an invoice to MYOB AccountRight." },
      {
        name: "MYOB duplicate guard",
        where: "Orders › Send to MYOB",
        what: "Banner and a block if the order has already gone across.",
      },
      { name: "Payments ledger", where: "Payments", what: "Payments with order, customer, method and status." },
      { name: "Delivery fee by suburb", where: "Suburbs", what: "The fee comes from the suburb. A manual fee is recorded as manual." },
      { name: "Agreed rates", where: "Customers › open one › Agreed rates", what: "A per-customer price on a product, and an optional delivery fee that replaces the suburb fee. Used on orders, quotes and the portal; a quoted price still wins." },
      { name: "Emailed invoices", where: "Customers › Email the invoice when finished · Orders › Email invoice", what: "Sends the printed invoice as an email to the accounts contact, automatically when the order finishes if the customer is set to, or by hand from the order panel. The order records when it went." },
      { name: "Portal visibility", where: "Products", what: "Hide a product or a whole category from the customer portal without archiving it." },
      { name: "Fuel surcharge", where: "Settings › Payments", what: "Per-delivery surcharge applied to delivery orders." },
    ],
  },
  {
    group: "The catalogue",
    items: [
      { name: "Product cards with photos", where: "Products › Cards", what: "Four across, with the photograph or a placeholder." },
      {
        name: "Photo upload",
        where: "Products › edit a product",
        what: "Upload from your computer; replaces and removes cleanly.",
      },
      {
        name: "Variants",
        where: "Products › edit a product",
        what: "One product, several sizes or finishes, each with its own SKU, price and stock.",
      },
      { name: "Specials", where: "Products › Specials", what: "Percent or amount off, with a date range." },
      {
        name: "Stock tracking",
        where: "Products › edit a product",
        what: "Off for everything carried over. Turn it on once you have counted a product.",
      },
    ],
  },
  {
    group: "Data in and out",
    items: [
      {
        name: "Customer import / export",
        where: "Customers › Import / Export CSV",
        what: "Round-trips the customer book, including contacts, in one file.",
      },
      {
        name: "Product import / export",
        where: "Products › Import / Export CSV",
        what: "Round-trips the catalogue. A number in the Stock column turns tracking on.",
      },
      {
        name: "Suburb import / export",
        where: "Suburbs › Import / Export CSV",
        what: "Round-trips delivery zones and rates. Can clear out suburbs the file does not mention.",
      },
      { name: "Import preview", where: "All three importers", what: "Shows every row and what will happen before anything is written." },
      { name: "Saved delivery addresses", where: "Customers › Delivery addresses", what: "The last six addresses per customer, captured as orders go out and editable by hand." },
      { name: "Item movement report", where: "Reports", what: "Gone out against still to go, per product — what to order in from the quarry." },
      { name: "Delete a customer", where: "Customers › Delete", what: "Deleted outright if they have never ordered; archived out of the book if they have, so their invoices still read." },
    ],
  },
  {
    group: "Portals and people",
    items: [
      {
        name: "Customer portal",
        where: "#/portal",
        what: "Account customers sign in with a PIN, see their orders and raise new ones.",
      },
      { name: "Driver portal", where: "#/driver", what: "Drivers see their runs, update status and attach delivery photos." },
      { name: "Team and PINs", where: "Team", what: "Super admin, admin and driver roles, each with a sign-in PIN." },
      { name: "Trucks", where: "Fleet", what: "Rego, type and status." },
      { name: "Assign a crew", where: "Dispatch board › Loading", what: "Truck and driver together. Admins who also drive are on the list, not only the drivers." },
    ],
  },
  {
    group: "Setup",
    items: [
      { name: "Business details", where: "Settings", what: "What prints on invoices and statements, including bank details." },
    ],
  },
];

export const RULES: Rule[] = [
  {
    title: "The suburb sets the delivery fee",
    what: "A delivery's fee comes from its suburb. A fee that differs is recorded as manual, so it is visible as a decision.",
    why: "Stops the same run being priced three ways by three people.",
  },
  {
    title: "A quote is not an order",
    what: "A quote is its own record under the customer. Nothing on it reaches the dispatch board, run sheets, reports, payments or statements, and it takes no order number. Taking it as an order creates a real order through the usual checks, at the quoted prices.",
    why: "A priced offer the customer never came back on must not look like work to do or money owed.",
  },
  {
    title: "A suburb with no fee blocks orders to it",
    what: "Blank is not zero. A suburb nobody has priced will not take an order until someone prices it.",
    why: "'Free delivery' and 'nobody has priced this' are different answers; only one should quietly charge nothing.",
  },
  {
    title: "A master order holds no line items",
    what: "On a split order the deliveries hold the goods; the master groups them. Its total is the sum of its splits.",
    why: "The old app let both hold lines and drift apart — 24 orders disagreed with themselves.",
  },
  {
    title: "Payment type is not payment method",
    what: "Type is the terms (prepaid, 7/14/30 day account). Method is how the money arrived (cash, card, direct debit).",
    why: "The old data mixed them, which is why some orders arrived with 'trade' as a payment type. Trade is a price list.",
  },
  {
    title: "Taking an order confirms it",
    what: "An order written up here starts at confirmed & preparing. Requested belongs to orders the yard did not raise — the customer portal puts them there, flagged, in the same lane.",
    why: "Two columns for one decision meant every order got dragged twice.",
  },
  {
    title: "A quantity is taken as typed",
    what: "The +/- buttons move by the unit's own step. A number you type is kept as it is — 0.33 of a metre stays 0.33.",
    why: "The step is how the buttons move, not a rule about what can be sold. Snapping a typed amount to the nearest quarter was the app arguing with the customer.",
  },
  {
    title: "Quoted beats agreed beats list",
    what: "A price on an order comes from the quote it was made from, else the customer's agreed rate, else the list price with any special.",
    why: "A quote is a promise and an agreed rate is a standing one; the list is what everyone else pays.",
  },
  {
    title: "Stop credit warns rather than bars",
    what: "An account over its limit shows the reason and will still take the order once someone ticks the box. The override is written into the order notes.",
    why: "The yard does carry good customers through a slow month. That is a decision somebody makes, so it is recorded as one.",
  },
  {
    title: "Nothing is written until you confirm",
    what: "Every importer shows the full plan first — what will be created, changed, skipped, and why.",
    why: "An import that surprises you has already done the damage.",
  },
  {
    title: "Stock is 'not tracked' until counted",
    what: "Everything carried over is marked not tracked, because the old app seeded rather than counted.",
    why: "There is no correct number to restore; there never was one. Count a product and turn it on.",
  },
  {
    title: "Statements wait for the full ledger",
    what: "Printing a statement loads the entire order history first.",
    why: "Ageing counts every unpaid order on the account. A statement drawn on part of the book would misstate what is owed.",
  },
  {
    title: "Sign-in loads two months, then the rest",
    what: "The last 60 days plus every order still open, however old.",
    why: "Screens that total across all time say so until the rest lands, rather than showing a figure that is quietly short.",
  },
  {
    title: "An order already in MYOB says so",
    what: "A pushed order shows a banner and will not go across again without an explicit override.",
    why: "Duplicates in MYOB are painful to unpick.",
  },
  {
    title: "Deleted orders are hidden, not destroyed",
    what: "Deleting sets a date; the row stays.",
    why: "History that other records point at stays readable.",
  },
  {
    title: "A customer with orders is archived, not deleted",
    what: "Never ordered, and they are gone for good. Ever ordered, and the record is kept and hidden — out of the book and every picker, still readable on their old orders.",
    why: "Statements, tax invoices and four years of history all read the name through that row.",
  },
  {
    title: "Each order starts on nobody",
    what: "The new-order screen no longer keeps the customer from the last order.",
    why: "The same customer rarely orders twice in a row, and the name sits in a corner nobody rereads — which is how goods end up on the wrong account.",
  },
];

/* Where change requests and bug reports go. Shown at the foot of the handbook so
   the two halves — how it works, and how to ask for it to work differently —
   are one click apart. */
export const CHANGE_LOG_URL = "https://docs.google.com/spreadsheets/d/1SZsJkrbX0O6eFuQGta5ueEreIRkaaVoQPh33AgKdg40/edit";
