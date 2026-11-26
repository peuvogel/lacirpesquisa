#!/usr/bin/env Rscript
set.seed(33045)
n <- 210
exposure <- rbinom(n, 1, .5)
age <- rnorm(n, 6.4, 1.3)
event_time <- ceiling(rexp(n, rate = exp(-3.5 + .57 * exposure + .1 * age)))
censor_time <- sample(1:80, n, replace = TRUE)
d <- data.frame(time = pmin(event_time, censor_time), event = as.integer(event_time <= censor_time), exposure, age)
km <- survival::survfit(survival::Surv(time, event) ~ exposure, data = d, conf.type = "log-log")
logrank <- survival::survdiff(survival::Surv(time, event) ~ exposure, data = d)
cox <- survival::coxph(survival::Surv(time, event) ~ exposure + age, data = d, ties = "efron",
  control = survival::coxph.control(eps = 1e-11))
ph <- survival::cox.zph(cox, transform = "identity", terms = FALSE)$table
out <- list(
  time = d$time, event = d$event, matrix = as.matrix(d[c("exposure", "age")]), terms = c("exposure", "age"),
  group = as.character(exposure),
  cox = list(beta = unname(coef(cox)), covariance = unname(vcov(cox)), logLikelihood = as.numeric(logLik(cox))),
  ph = unname(ph),
  logRank = list(chiSquare = logrank$chisq, df = 1, p = logrank$pvalue),
  curves = list(time = km$time, risk = km$n.risk, event = km$n.event, censor = km$n.censor,
    value = km$surv, lower = km$lower, upper = km$upper)
)
args <- commandArgs(TRUE)
target <- if (length(args)) args[[1]] else "src/features/advanced-analysis/testData/survival-r.json"
jsonlite::write_json(out, target, auto_unbox = TRUE, digits = 16, na = "null")
