# Linker phase timing report

Generated: 2026-12-23T07:42:01.825Z. Fresh Node.js process per trial; source reads and module loading excluded; profiler is synchronous and opt-in.

Parse mode: parallel, up to 4 workers.

Every +10 service point has one phase-profiled run. Control points 10, 80, 140, 180, 210, 220, 250 have three runs and report medians.

![Linker phase timings](phase-timings.svg)

![Secondary linker phase timings](secondary-phase-timings.svg)

## Finding

At 250 services, logical relationship materialization consumes 89.2 ms (1.2% of 7411.3 ms total). No operator implementation graph is built inside the relationship loop. The indexed graph is built once during completion in 53.4 ms.

Cold link time grows 16.5× while service count grows 25×. The other top-level phases at full scale are: parallel parsing 4814.4 ms, source classification 1.0 ms, snapshot build 1.4 ms, workspace 369.2 ms, deployment 54.5 ms, projections 571.2 ms, completion 1494.4 ms.

Inside logical relationship materialization, the remaining measured work is: endpoint snapshots 26.4 ms, operator implementation 25.5 ms, resolution and bookkeeping 37.3 ms.

## Measurements

| Services | Flows | Trials | Total ms | Parse ms | Classify ms | Workspace ms | Deployment ms | Logical ms | Rebuild graph ms | Projection ms | Complete ms |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 100 | 3 | 448.3 | 329.7 | 0.1 | 30.4 | 3.3 | 5.5 | 0.0 | 10.7 | 64.2 |
| 20 | 200 | 1 | 695.6 | 478.0 | 0.1 | 57.6 | 6.4 | 8.8 | 0.0 | 21.4 | 120.9 |
| 30 | 300 | 1 | 986.2 | 682.9 | 0.1 | 67.1 | 7.8 | 12.2 | 0.0 | 32.7 | 180.9 |
| 40 | 400 | 1 | 1264.5 | 848.7 | 0.2 | 96.8 | 10.1 | 16.6 | 0.0 | 46.4 | 242.9 |
| 50 | 500 | 1 | 1547.2 | 1066.1 | 0.3 | 91.0 | 11.9 | 20.2 | 0.0 | 58.3 | 296.1 |
| 60 | 600 | 1 | 1856.5 | 1264.8 | 0.2 | 106.9 | 14.2 | 23.0 | 0.0 | 74.1 | 370.2 |
| 70 | 700 | 1 | 2112.4 | 1443.6 | 0.3 | 125.7 | 16.1 | 27.7 | 0.0 | 87.7 | 407.4 |
| 80 | 800 | 3 | 2356.0 | 1588.6 | 0.3 | 133.2 | 19.2 | 30.6 | 0.0 | 105.2 | 480.7 |
| 90 | 900 | 1 | 2663.3 | 1812.7 | 0.4 | 152.9 | 21.4 | 34.8 | 0.0 | 124.3 | 512.4 |
| 100 | 1000 | 1 | 2905.5 | 1965.1 | 0.4 | 162.4 | 24.1 | 37.9 | 0.0 | 142.3 | 569.4 |
| 110 | 1100 | 1 | 3284.9 | 2219.2 | 0.4 | 177.9 | 25.2 | 41.4 | 0.0 | 163.6 | 653.2 |
| 120 | 1200 | 1 | 3456.1 | 2309.1 | 0.4 | 189.6 | 28.7 | 44.5 | 0.0 | 185.5 | 694.2 |
| 130 | 1300 | 1 | 3749.9 | 2480.2 | 0.5 | 206.5 | 30.0 | 49.3 | 0.0 | 210.0 | 768.9 |
| 140 | 1400 | 3 | 4097.5 | 2736.4 | 0.5 | 217.9 | 31.2 | 50.9 | 0.0 | 231.8 | 812.6 |
| 150 | 1500 | 1 | 4330.6 | 2869.6 | 0.5 | 229.8 | 34.2 | 56.4 | 0.0 | 254.9 | 880.5 |
| 160 | 1600 | 1 | 4679.4 | 3153.7 | 0.6 | 245.8 | 35.6 | 57.9 | 0.0 | 283.5 | 897.4 |
| 170 | 1700 | 1 | 4920.2 | 3223.8 | 0.7 | 262.7 | 37.3 | 61.8 | 0.0 | 305.5 | 1023.2 |
| 180 | 1800 | 3 | 5212.3 | 3432.4 | 0.6 | 280.3 | 39.9 | 65.8 | 0.0 | 336.7 | 1055.7 |
| 190 | 1900 | 1 | 5633.6 | 3721.8 | 0.7 | 294.5 | 42.9 | 69.8 | 0.0 | 366.6 | 1131.9 |
| 200 | 2000 | 1 | 5884.2 | 3917.8 | 0.9 | 307.6 | 44.0 | 72.1 | 0.0 | 410.7 | 1121.5 |
| 210 | 2100 | 3 | 6152.8 | 4035.7 | 0.7 | 341.7 | 46.9 | 77.5 | 0.0 | 440.7 | 1208.0 |
| 220 | 2200 | 3 | 6552.1 | 4269.3 | 0.8 | 336.4 | 48.1 | 79.8 | 0.0 | 470.5 | 1320.8 |
| 230 | 2300 | 1 | 6866.5 | 4466.3 | 0.8 | 385.7 | 51.6 | 84.6 | 0.0 | 504.9 | 1366.3 |
| 240 | 2400 | 1 | 7190.1 | 4742.9 | 0.9 | 381.3 | 52.3 | 89.5 | 0.0 | 532.1 | 1384.9 |
| 250 | 2500 | 3 | 7411.3 | 4814.4 | 1.0 | 369.2 | 54.5 | 89.2 | 0.0 | 571.2 | 1494.4 |

Raw profiler events and call counts are in [raw.json](raw.json); selected phase medians are in [summary.csv](summary.csv).
