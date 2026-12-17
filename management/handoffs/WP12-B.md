# WinterVault — WP12-B Handoff: Reproducible Scientific Benchmarking & Holdout Evaluation

Date: 2026-12-17 | Engineer: Aryan | Branch: `feature/wp12b-benchmark` | Contract Version: `0.1 (FROZEN)`

---

## 1. Scope and Ownership

- **Package:** `WP12-B` (Reproducible benchmarks and offline 300-scenario holdout evaluation)
- **Owner:** Aryan
- **Owned / Created Files:**
  - `tests/integration/benchmark_runner.py` — Deterministic 300-scenario holdout generator, production engine benchmark runner, monotonic runtime profiler, stress/edge-case runner, and JSON/CSV/Markdown report writer.
  - `tests/integration/test_benchmark.py` — Pytest integration suite verifying determinism, 300 distinct schema-valid holdout scenarios, all 5 strategies, evaluator verification, unreachable/infeasible/timeout stress cases, non-finite metric rejection, no request mutation, and cross-run reproducibility.
  - `management/benchmarks/wp12b_benchmark_results.json` — Machine-readable benchmark output.
  - `management/benchmarks/wp12b_holdout_comparison.csv` — CSV summary table across training (3) and holdout (300) scenarios.
  - `management/benchmarks/WP12B_BENCHMARK_REPORT.md` — Human-readable scientific benchmark report.
  - `management/handoffs/WP12-B.md` — This handoff document.
- **Unmodified Packages:** Zero modifications to frozen contracts (`GEMINI.md`, `contracts/`), `WP02` (`tools/data/`), `WP03` (`validation.py`), `WP04` (`graph.py`), `WP05` (`optimizer.py`), `WP06-A` (`evaluator.py`), `WP06-B` (`baselines.py`), or `WP12-A` (`helpers.py`, `conftest.py`, `test_end_to_end.py`).

---

## 2. Benchmark Methodology

1. **Identical Resource & Scenario Input:** All five strategies (`optimized`, `population`, `equal`, `gap`, `operator`) are solved on the canonical Zanskar `OptimizationRequest` (`datasets/zanskar_network.json` + `datasets/zanskar_scenarios.json`, `input_sha256`: `dbe8a797ca90deb3db58ecd9e6c621367f34312a9dbba978b46421689b1e41ae`, `38,000 kg` dispatch budget, `alpha = 0.60`).
2. **Production Engine Only:** Uses `build_dispatch_graph`, `build_physical_flow_system`, `validate_and_solve_operator_raw`, `solve_optimal_plan`, `generate_baseline_raws`, `materialize_and_verify_plan`, and `evaluate_plan` directly. Zero reimplementation of solver or baseline logic.
3. **Evaluator Verification:** Every generated `RawSolution` is materialized and verified via `materialize_and_verify_plan` (`check_alpha=True` for `optimized`, `check_alpha=False` for baselines).
4. **Zero-Reoptimization Holdout:** Frozen `allocations` and `flows` from each strategy are evaluated offline across `300` held-out scenarios using `evaluate_plan(..., scenarios=holdout_scenarios)`.

---

## 3. Holdout Dataset Methodology

- **Generator:** `generate_zanskar_holdout_scenarios(req, count=300, seed=20261217)` using `random.Random(20261217)`.
- **Distinctness & Schema:** Produces `300` unique `SCN_HOLDOUT_001`..`SCN_HOLDOUT_300` scenarios with strictly distinct `isolation_days_by_community` vectors (disjoint from the 3 training scenarios), normalized positive weights summing to `1.0` within `1e-8`, and `Scenario` JSON Schema (`0.1`) compliance.
- **Regimes:** Spans 4 synthetic winter severity strata: mild/zero-edge (`0–18` days), moderate (`12–26` days), extended (`20–36` days), and severe (`26–45` days, up to `planning_horizon_days=45`), with contextual `post_dispatch_closed_road_ids`.
- **Provenance:** Explicitly labeled `source.kind = "synthetic"`; does **not** claim real-world calibrated closure probabilities.

---

## 4. Metrics & Definitions

All metrics are finite and use consistent units (`kg`, `kg-km`, ratios in `[0, 1]`, or `ms`):
- `total_weighted_demand_kg`: $\sum_s p_s \sum_i D_{is}$
- `total_allocated_kg`: $\sum_i x_i$
- `unused_dispatch_budget_kg`: $\min(\text{available\_stock\_kg}, \text{dispatch\_capacity\_kg}) - \sum_i x_i$
- `unused_warehouse_stock_kg`: $\text{available\_stock\_kg} - \sum_i x_i$
- `weighted_unmet_kg`: `Plan.weighted_unmet_kg` ($\sum_s p_s \sum_i \max(0, D_{is} - b_i - x_i)$)
- `mean_unmet_kg`: unweighted mean of `ScenarioOutcome.total_unmet_kg`
- `worst_unmet_kg`: `Plan.worst_unmet_kg` ($\max_s \sum_i u_{is}$)
- `weighted_fulfilled_ratio`: $\sum_s p_s \sum_i \min(D_{is}, b_i + x_i) / \sum_s p_s \sum_i D_{is}$
- `minimum_coverage_ratio`: `Plan.minimum_coverage_ratio` ($\min_{i, s: D_{is} > 0} \text{coverage}_{is}$)
- `fairness_violations_count`: count of $(i, s)$ pairs with $D_{is} > 0$ and $\text{coverage}_{is} < \alpha - 10^{-8}$
- `total_distance_kg_km`: $\sum_{e \in \text{flows}} f_e \cdot \text{distance}_e$

---

## 5. Exact Test Results

Executed from repository root with `$env:PYTHONPATH = "."` (`Python 3.13.5`, `pytest 8.4.2`, `scipy 1.17.0`, `numpy 2.4.1`):
- `tests/integration/test_benchmark.py`: **6 passed** (`7.84s`).
- Full `tests/unit/` + `tests/integration/` regression suite: **225 passed** in `16.59s` (`0` failed, `0` skipped).

---

## 6. Performance Results (Monotonic Timing)

Measured separately from correctness (`1` cold-start run + `20` warm runs on canonical Zanskar request):
- **Full 5-strategy engine + evaluator:** cold `147.25 ms`, min `93.03 ms`, median `137.42 ms`, mean `145.72 ms`, p95 `194.97 ms`, max `196.89 ms` (well within `< 2000 ms` warm solver target).
- **Optimizer (3-stage LP):** cold `44.05 ms`, min `17.30 ms`, median `39.90 ms`, mean `41.00 ms`, p95 `53.15 ms`, max `58.19 ms`.
- **System Baselines (3x 2-stage L1 LP):** cold `74.31 ms`, min `64.82 ms`, median `79.44 ms`, mean `86.27 ms`, p95 `133.13 ms`, max `139.07 ms`.
- **Offline `evaluate_plan` (5 strategies x 300 scenarios = 1,500 evaluations):** `254.61 ms`.

---

## 7. Known Limitations

- All operational parameters and 300 holdout scenarios are synthetic planning data, not real-world calibrated closure predictions.
- Out-of-sample holdout scenarios reaching up to `45` isolation days cause fairness violations (`< 0.60`) for all frozen plans, including `optimized` (`189/1481`), because `optimized` is constrained to `alpha >= 0.60` on the `3` training scenarios (max `40` days) and not reoptimized on holdout.
- Environment note: global Python is `3.13.5` with `pytest 8.4.2`, so pytest is invoked with `-c NUL -p no:cacheprovider` to bypass `minversion = "9.0"` in `pyproject.toml`.

---

## 8. Reproduction & Integration Instructions

```powershell
$env:PYTHONPATH = "."
python -m pytest -c NUL -p no:cacheprovider -v tests/integration/test_benchmark.py
python -m tests.integration.benchmark_runner
```

Artifacts are written deterministically to `management/benchmarks/`.
