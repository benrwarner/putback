---
title: MCP tools
description: Every tool putback's MCP server offers, with its inputs.
---
This list is generated from the server's code. Agents read the same descriptions, so you do not need to teach them.

- **Names work.** A part or project can be given by name, part number or id. If it matches more than one, nothing changes and the options come back.
- **Answers are sentences.** Each result has a `message` ready to pass on, such as "Took 2 x 10k resistor for Weather station. 46 left in shelf 2, bucket 14.", plus the same facts as `structuredContent`.
- **Retries.** `use_part`, `return_part`, `restock_part`, `consume_part` and a confirmed `receive_shipment` move stock on every call. After a timeout, check `recent_activity` before repeating one.
- **No deleting.** That stays in the web page.

`lookup_component` and `add_component` appear only when part lookup is on. The whole server can be switched off with the **Agent access** feature.

The server also has three MCP resources: `putback://summary`, `putback://part/{id}` and `putback://project/{id}`.

<!-- tools -->
