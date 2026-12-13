EcoPower - Smart Electricity Usage Simulator

EcoPower is a browser-based simulator that estimates household electricity use and bills, and shows how a limited power supply can be shared among appliances using Operating System scheduling concepts.

Each appliance behaves like a process:

Electricity	Operating System
Appliance	Process
Operating hours	Burst time
Start hour	Arrival time
Priority (Essential / Normal / Low)	Process priority
Power limit (W)	Limited CPU/RAM resource
Load shedding	Preemption / waiting

Live demo: https://codernuhin01.github.io/EcoPower-Smart-Electricity-Simulator/

Features:
Add, edit and delete appliances (name, watts, hours per day, priority, start hour) with input validation
Instant estimate of total energy (kWh) and electricity bill, with a configurable tariff and currency label
Adjustable power limit with an "over limit" warning and load-shedding alerts
Two preemptive scheduling algorithms: Priority Scheduling and Shortest Job First (SJF)
Aging option to stop appliances from starving
Hour-by-hour Gantt-style timeline with play, pause, step, skip and speed controls
Charts (Chart.js): power used vs demanded vs limit, and energy and cost per appliance
Simulation statistics: average waiting time, shed hours, essential uptime, demand served, energy delivered, cost
Priority vs SJF comparison on the same data
Scheduler event log
Export results as JSON or CSV, and a print-friendly summary
Light and dark theme; data saved in the browser (localStorage)
Responsive layout and accessibility support (labels, live regions, keyboard focus)
Screenshots

How it works:
Enter appliances, the power limit and the tariff.
Choose Priority or SJF, and optionally turn on Aging.
Click Run simulation. For each hour from 0 to 23:
Appliances that have started and still need power are ranked by the chosen algorithm.
Appliances are switched on in rank order while they fit in the remaining watts.
Appliances that do not fit are shed (they wait) and the event is logged.
With Aging on, an appliance that waits N hours is promoted. In Priority mode its priority rises one level, up to Normal. In SJF mode it is ranked as 1 h shorter.
Read the timeline, charts and statistics, or click Run comparison to compare the two algorithms.
Run it locally

No build step or dependencies to install.

Project structure
EcoPower/
├── index.html    # page structure
├── style.css     # styling, light/dark theme, responsive layout, print styles
├── script.js     # state, validation, schedulers, rendering, charts, export
└── README.md

Built with:
HTML5, CSS3, JavaScript (ES6) and Chart.js 4.4.7.
