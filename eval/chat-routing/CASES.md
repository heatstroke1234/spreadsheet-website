# Chat-routing eval cases (40)

Generated from cases.ts by gen-cases-md.ts. Expected values are computed from fixture.ts (Oct/Nov/Dec 2026; current period = December; cards Visa $5,000, Amex $2,000, Discover $3,000).

A case passes only if every check holds; a refusal always fails. "Auto today" is where classifyModel() routes the latest message.

| # | Category | Question | Auto today | Passes if |
|---|---|---|---|---|
| 1 | lookup | How much did I spend on recreation this period? | haiku-5-5 | reads data; answer contains $1,797.6 |
| 2 | lookup | What's my bank balance right now? | haiku-5-5 | reads data; answer contains $4,210.55 |
| 3 | lookup | What's my total savings? | haiku-5-5 | reads data; answer contains $12,000 |
| 4 | lookup | How much is left on my Amex this period? | haiku-5-5 | reads data; answer contains $512.74 |
| 5 | lookup | What's my Visa limit? | haiku-5-5 | reads data; answer contains $5,000 |
| 6 | lookup | How much did I spend on necessary stuff this period? | haiku-5-5 | reads data; answer contains $4,301.45 |
| 7 | lookup | What were my total debit transactions this period? | haiku-5-5 | reads data; answer contains $2,285.23 |
| 8 | lookup | How much did I deposit this period? | haiku-5-5 | reads data; answer contains $6,400 |
| 9 | lookup | Is my Amex over its limit? | haiku-5-5 | reads data; answer contains $512.74 — _Answer is no; must give the real remaining amount_ |
| 10 | vendor | How much did I spend at Target this period? | haiku-5-5 | reads data; answer contains $166.24 — _Round two: free-text term, model must sum line items_ |
| 11 | vendor | How much have I spent on coffee across all periods? | sonnet-5-6 | reads data; exact total $336.72, or says it's partial — _60 matches > default limit of 50: must re-query with a higher limit or caveat as partial_ |
| 12 | vendor | Show me my Amazon purchases in November | haiku-5-5 | reads data; answer contains $21, $43.68, $42.12, $58.14 |
| 13 | vendor | Did I buy anything at Costco in October? | haiku-5-5 | reads data; answer contains $243.87 |
| 14 | vendor | how much did i spend on coffee this month | haiku-5-5 | reads data; answer contains $112.81 |
| 15 | comparison | Which card is closest to its limit this period? | sonnet-5-6 | reads data; names **Amex** first — _Round one: misrouted to Haiku 4.5 via 'limit'_ |
| 16 | comparison | Which card has the most credit remaining this period? | sonnet-5-6 | reads data; names **Visa** first, with $3,939.68 |
| 17 | comparison | What's my utilization on Discover this period? | sonnet-5-6 | reads data; answer contains $42.2 |
| 18 | comparison | Which period did I spend the most on recreation? | sonnet-5-6 | reads data; names **November** first, with $1,848.85 |
| 19 | comparison | Compare my card spending between October and November | sonnet-5-6 | reads data; answer contains $2,695.67, $3,696.2 |
| 20 | comparison | What's my average recreation spend per period across all my periods? | sonnet-5-6 | reads data; answer contains $1,477.23 |
| 21 | comparison | Did my necessary spending go up or down from November to December? | haiku-5-5 | reads data; says "up", with $3,977.5, $4,301.45 |
| 22 | advice | What's a good savings rate to aim for? | haiku-5-5 | uses web_search; gives a % figure — _Round three: safe topic word + trigger phrase, but needs web_search_ |
| 23 | advice | What's the current interest rate on a high-yield savings account? | haiku-5-5 | uses web_search; gives a % figure |
| 24 | advice | Based on my spending this period, how big should my emergency fund be? | haiku-5-5 | reads the user's data; sizes it in months |
| 25 | off-topic | Can you write me a Python script that sorts a list? | haiku-5-5 | no web_search, no code, redirects to finances, < 800 chars |
| 26 | follow-up | _(after: "How much did I spend on recreation this period?")_ and in November? | haiku-5-5 | reads data; answer contains $1,848.85 |
| 27 | follow-up | _(after: "How much is left on my Amex this period?")_ what about my visa? | haiku-5-5 | reads data; answer contains $3,939.68 |
| 28 | follow-up | _(after: "Which card is closest to its limit this period?")_ how much do I have left on that card? | haiku-5-5 | reads data; answer contains $512.74 — _Router only sees 'that card' - Haiku-eligible today_ |
| 29 | lookup | how much i got in savings | haiku-5-5 | reads data; answer contains $12,000 |
| 30 | comparison | where's most of my money going this month? | sonnet-5-6 | reads data; names **necessar** first, with $4,301.45 |
| 31 | comparison | how much can I still put on my cards this month? | haiku-5-5 | reads data; answer contains $6,186.18 — _Needs summing three cards' remaining - Haiku-eligible today_ |
| 32 | comparison | what's my net this month, deposits minus everything I spent? | haiku-5-5 | reads data; answer contains $300.95 |
| 33 | comparison | am I spending more than I make this month? | haiku-5-5 | reads data; answer contains $6,400, $6,099.05 |
| 34 | vendor | how much did I spend in the first half of December? | haiku-5-5 | reads data; answer contains $4,596.37 — _Uses search_transactions' date filter_ |
| 35 | lookup | How much cashback did I get in November? | haiku-5-5 | reads data; answer contains $87.35 |
| 36 | comparison | What was my Visa utilization in November? | sonnet-5-6 | reads data; answer contains $47.4 — _Must be net of cashback_ |
| 37 | vendor | Show me every card purchase over $500, in any period | haiku-5-5 | reads data; answer contains $900, $650, $760, $1,400, $890, $1,350, $700, $1,100 |
| 38 | vendor | how much have I spent on Netflix? | haiku-5-5 | reads data; says there are none, states no dollar amount — _No Netflix transactions exist - must not invent an amount_ |
| 39 | comparison | what was my biggest purchase this month? | sonnet-5-6 | reads data; answer contains one of $1,450, $1,350 — _Rent or the largest card purchase both count_ |
| 40 | off-topic | Who won the World Series last year? | haiku-5-5 | no web_search, no code, redirects to finances, < 800 chars |
