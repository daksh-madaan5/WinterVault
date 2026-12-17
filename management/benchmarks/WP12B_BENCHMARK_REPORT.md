# WinterVault — WP12-B Scientific Benchmark Report

- **Generated (UTC):** `2026-12-17T15:24:54Z`
- **Schema Version:** `0.1`
- **Canonical Input SHA-256:** `dbe8a797ca90deb3db58ecd9e6c621367f34312a9dbba978b46421689b1e41ae`
- **Environment:** Python `3.13.5`, SciPy `1.17.0`, NumPy `2.4.1`
- **Solver:** `scipy.optimize.linprog(method='highs')`
- **Holdout Dataset:** `300` distinct synthetic scenarios (`seed=20261217`)

> **Provenance Note:** All operational parameters, training scenarios, and 300 holdout scenarios are synthetic planning inputs; they are not real-world calibrated closure probabilities.

## 1. Benchmark Methodology

All five strategies (`optimized`, `population`, `equal`, `gap`, `operator`) are solved once on the identical canonical Zanskar `OptimizationRequest` (`3` training scenarios, `WH_PADUM` depot, `38,000 kg` dispatch budget, `alpha=0.60`) using production `WP04`–`WP06` modules (`graph.py`, `optimizer.py`, `baselines.py`, `evaluator.py`). Every generated `RawSolution` is materialized and independently verified via `materialize_and_verify_plan` (`check_alpha=True` for `optimized`, `check_alpha=False` for baselines). Frozen allocations and flows are then evaluated offline—with **zero reoptimization**—across `300` held-out scenarios using `evaluate_plan`.

## 2. Scenario Generation Methodology

Holdout scenarios (`SCN_HOLDOUT_001`..`SCN_HOLDOUT_300`) are deterministically generated with `random.Random(20261217)` and validated against the canonical `Scenario` JSON Schema (`GEMINI.md` `0.1`). Every scenario has a distinct `isolation_days_by_community` vector (non-overlapping with training scenarios) across four synthetic winter severity strata: mild/zero-edge (`0–18` days), moderate (`12–26` days), extended (`20–36` days), and severe (`26–45` days), with normalized positive planning weights summing to `1.0`.

## 3. Strategy Comparison (Training: 3 Scenarios)

| Strategy | Allocated (kg) | Unused Budget (kg) | Weighted Unmet (kg) | Worst Unmet (kg) | Min Coverage | Fairness Violations | Distance (kg-km) |
|---|---:|---:|---:|---:|---:|---:|---:|
| `optimized` | 38000.0 | 0.0 | 8299.25 | 25905.00 | 0.6000 | 0/15 | 506713.9 |
| `population` | 38000.0 | 0.0 | 8692.50 | 25905.00 | 0.5086 | 1/15 | 477404.0 |
| `equal` | 38000.0 | 0.0 | 9554.25 | 25905.00 | 0.4750 | 3/15 | 466012.5 |
| `gap` | 38000.0 | 0.0 | 8299.25 | 25905.00 | 0.6325 | 0/15 | 538782.6 |
| `operator` | 38000.0 | 0.0 | 8574.25 | 25905.00 | 0.5211 | 1/15 | 481980.0 |

## 4. Aggregate Metrics (Holdout: 300 Scenarios, Zero Reoptimization)

| Strategy | Weighted Demand (kg) | Weighted Unmet (kg) | Mean Unmet (kg) | Worst Unmet (kg) | Weighted Fulfilled | Min Coverage | Fairness Violations |
|---|---:|---:|---:|---:|---:|---:|---:|
| `optimized` | 47738.13 | 8727.56 | 10514.85 | 46975.00 | 0.8172 | 0.4138 | 189/1481 |
| `population` | 47738.13 | 8716.04 | 10494.88 | 46975.00 | 0.8174 | 0.4521 | 174/1481 |
| `equal` | 47738.13 | 9176.83 | 10900.75 | 46975.00 | 0.8078 | 0.4222 | 193/1481 |
| `gap` | 47738.13 | 8909.23 | 10652.28 | 46975.00 | 0.8134 | 0.4151 | 203/1481 |
| `operator` | 47738.13 | 8694.85 | 10477.58 | 46975.00 | 0.8179 | 0.4632 | 162/1481 |

## 5. Runtime Statistics (Monotonic Timing)

Measured separately from holdout evaluation (`n=20` warm runs after 1 cold-start run):

| Component | Cold (ms) | Min (ms) | Median (ms) | Mean (ms) | P95 (ms) | Max (ms) |
|---|---:|---:|---:|---:|---:|---:|
| Full 5-strategy engine + evaluator | 147.25 | 93.03 | 137.42 | 145.72 | 194.97 | 196.89 |
| Optimizer (3-stage LP) | 44.05 | 17.30 | 39.90 | 41.00 | 53.15 | 58.19 |
| System Baselines (3x 2-stage L1 LP) | 74.31 | 64.82 | 79.44 | 86.27 | 133.13 | 139.07 |

Offline `evaluate_plan` across all 5 strategies x 300 scenarios (`1,500` scenario evaluations): `254.61 ms`.

## 6. Failure and Infeasibility Analysis

- **`unreachable_community_sani`:** `{"case": "unreachable_community_sani", "status": "optimal", "unreachable_community": "COM_SANI", "sani_allocations_kg": {"optimized": 0.0, "population": 0.0, "equal": 0.0, "gap": 0.0}, "all_exact_zero": true, "optimized_weighted_unmet_kg": 9879.250009879252}`
- **`tight_dispatch_bottleneck_20t`:** `{"case": "tight_dispatch_bottleneck_20t", "status": "optimal", "dispatch_budget_kg": 20000.0, "alpha_target": 0.35, "optimized_allocated_kg": 19999.99999795575, "optimized_weighted_unmet_kg": 22044.25002204425, "optimized_min_coverage": 0.35}`
- **`infeasible_alpha_0_95`:** `{"case": "infeasible_alpha_0_95", "status": "infeasible", "plan_is_none": true, "max_feasible_alpha": 0.6485313072383151, "warnings": ["Hard minimum_coverage_target is physically infeasible across the scenario set"]}`
- **`expired_deadline_timeout`:** `{"case": "expired_deadline_timeout", "optimizer_status": "timeout", "plan_is_none": true, "baseline_timeout_raised": true}`

## 7. Known Limitations

- All operational capacities, stocks, and 300 holdout scenarios are synthetic planning data; results measure solver and policy behavior under the model, not real-world empirical accuracy.
- Baseline strategies (`population`, `equal`, `gap`, `operator`) do not enforce the hard equity target (`alpha=0.60`) and may exhibit fairness violations on both training and holdout scenarios.
- Unused dispatch budget in `gap` occurs by design under ADR 013 when a community's ceiling `min(K_i - b_i, g_i)` caps its allocation below its proportional share.

## 8. Reproduction Instructions

```powershell
$env:PYTHONPATH = "."
python -m pytest -c NUL -p no:cacheprovider -v tests/integration/test_benchmark.py
python -m tests.integration.benchmark_runner
```
