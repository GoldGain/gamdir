# Client-task readiness

The connected Gamdir database currently contains 57 open rows marked `is_sample = true` and zero non-sample live tasks. Keep them as samples until the owner supplies real, authorized work. Never change a sample flag or invent a client, rate, asset, capacity, or country list to make the board look active.

Use [client-task-import-template.csv](./client-task-import-template.csv) to assemble each genuine offer. The current production schema is not a bulk importer for this template; submit the completed, rights-cleared dataset for a reviewed schema migration and controlled import. Before publication, confirm all of the following for each task: client permission to publish and assign, sanitized/authorized assets, task-specific annotation schema and instructions, rate amount/currency/unit, start/end and capacity, eligible ISO-3166-1 country codes, QA/rejection rules, submission format, reviewer SLA, payout method/schedule, and actual funding.

A listing must not appear as live unless its client reference, instruction set, country eligibility, rate and unit, task capacity, terms, and payout funding are verified. No country picker should list places inferred from a sample or profile. Apply the owner's Kenya/East Africa exclusion only after the exact exclusion/eligibility code list is confirmed; region definitions and territories are ambiguous.

No task submission/quality review workflow or payout processor is currently connected. Admin payout controls only record externally executed transfers. Do not let a task dataset create an expectation of earnings without an end-to-end, funded task lifecycle.
