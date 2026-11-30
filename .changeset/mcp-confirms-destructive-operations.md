---
'@deadair/api': minor
---

Claude, or any app connected to the station over MCP, can no longer delete or overwrite anything on its own say-so. Before an operation that removes or overwrites something (a character, an item in the running order, a record's audio), and before it stops the station or takes a presenter off the air, the station now asks you itself, in the app, naming what is about to run and what it was given, and runs it only if you say yes. Saying no, or not answering within two minutes, changes nothing. An app that cannot show you a question is refused those operations and pointed at the console. Reading and the station's other changes work as before. Apps that connect now hold a session with the station; when a restart or an update ends it, the station tells the app to start a new one.
