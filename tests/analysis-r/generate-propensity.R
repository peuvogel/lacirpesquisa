args <- commandArgs(trailingOnly = TRUE)
output <- if (length(args)) args[[1]] else "src/features/advanced-analysis/testData/propensity-r.json"
controls <- c(15, 20, 25, 35, 40, 46, 55, 60, 65, 68, 80, 95, 110, 115, 130, 150, 172, 193)
exposed <- c(39, 47, 54, 65, 68, 71, 79, 94, 107, 116, 128, 149, 171, 190, 224, 250)
d <- data.frame(
  id = c(sprintf("C%02d", seq_along(controls)), sprintf("T%02d", seq_along(exposed))),
  treated = rep(c(0L, 1L), c(length(controls), length(exposed))),
  beds_before = c(controls, exposed),
  region_before = c(0L, 1L, 0L, 1L, 1L, 0L, 1L, 0L, 1L, 0L, 1L, 1L, 0L, 1L, 0L, 1L, 0L, 1L,
    0L, 0L, 1L, 1L, 0L, 1L, 1L, 1L, 0L, 1L, 0L, 1L, 0L, 1L, 0L, 0L)
)
fit <- glm(treated ~ beds_before + region_before, data = d, family = binomial(), control = glm.control(epsilon = 1e-12))
d$logit <- predict(fit, type = "link")
d$score <- predict(fit, type = "response")
treated <- which(d$treated == 1L)
control <- which(d$treated == 0L)
treated_range <- range(d$logit[treated])
control_range <- range(d$logit[control])
common <- c(max(treated_range[1], control_range[1]), min(treated_range[2], control_range[2]))
inside <- which(d$logit >= common[1] & d$logit <= common[2])
pooled_logit_sd <- sqrt(mean(c(var(d$logit[treated]), var(d$logit[control]))))
caliper <- 0.2 * pooled_logit_sd
eligible_treated <- intersect(treated, inside)
eligible_treated <- eligible_treated[order(-d$logit[eligible_treated], d$id[eligible_treated])]
available <- intersect(control, inside)
matched_treated <- integer()
matched_control <- integer()
for (i in eligible_treated) {
  distance <- abs(d$logit[available] - d$logit[i])
  possible <- which(distance <= caliper)
  if (!length(possible)) next
  j <- available[possible[order(distance[possible], d$id[available[possible]])[1]]]
  matched_treated <- c(matched_treated, i)
  matched_control <- c(matched_control, j)
  available <- setdiff(available, j)
}
matched <- c(matched_treated, matched_control)
d$inCommonSupport <- seq_len(nrow(d)) %in% inside
d$weight <- as.integer(seq_len(nrow(d)) %in% matched)
covariate_names <- c("beds_before", "region_before")
covariate_kinds <- c("numeric", "binary")
balance <- lapply(seq_along(covariate_names), function(j) {
  covariate <- d[[covariate_names[j]]]
  treated_mean <- mean(covariate[treated])
  control_mean <- mean(covariate[control])
  standardizer <- if (covariate_kinds[j] == "numeric") sqrt(mean(c(var(covariate[treated]), var(covariate[control]))))
    else sqrt(mean(c(treated_mean * (1 - treated_mean), control_mean * (1 - control_mean))))
  list(name = covariate_names[j], standardizer = standardizer,
    before = (treated_mean - control_mean) / standardizer,
    after = (mean(covariate[matched_treated]) - mean(covariate[matched_control])) / standardizer)
})

outcome <- 0.03 + d$beds_before %% 17 / 1000 + seq_len(nrow(d)) %% 7 / 1000 + 0.012 * d$treated
a <- outcome[matched_treated]
b <- outcome[matched_control]
paired <- t.test(a, b, paired = TRUE)
result <- list(
  input = list(covariates = lapply(seq_along(covariate_names), function(j) {
    list(name = covariate_names[j], kind = covariate_kinds[j], timing = "pre-exposure")
  }), hospitals = lapply(seq_len(nrow(d)), function(i) {
    list(id = d$id[i], treated = d$treated[i], baseline = as.list(d[i, covariate_names]))
  })),
  outcomes = lapply(seq_len(nrow(d)), function(i) list(id = d$id[i], value = outcome[i])),
  coefficients = lapply(names(coef(fit)), function(term) list(term = term, beta = unname(coef(fit)[term]))),
  hospitals = lapply(seq_len(nrow(d)), function(i) {
    as.list(d[i, c("id", "treated", "logit", "score", "weight", "inCommonSupport")])
  }),
  pairs = lapply(seq_along(matched_treated), function(i) {
    t <- matched_treated[i]
    c <- matched_control[i]
    list(treatedId = d$id[t], controlId = d$id[c], distance = abs(d$logit[t] - d$logit[c]), difference = outcome[t] - outcome[c])
  }),
  support = list(treated = treated_range, control = control_range, common = common),
  pooledLogitSd = pooled_logit_sd, caliper = caliper, balance = balance,
  diagnostics = list(treated = length(treated), controls = length(control), matchedPairs = length(matched_treated),
    outsideSupport = as.list(d$id[!d$inCommonSupport]), unmatchedInSupport = as.list(d$id[d$inCommonSupport & !d$weight])),
  att = list(estimate = unname(paired$estimate), treatedMean = mean(a), controlMean = mean(b), se = paired$stderr,
    ci95 = unname(paired$conf.int), p = paired$p.value, df = unname(paired$parameter))
)
jsonlite::write_json(result, output, auto_unbox = TRUE, digits = 16, pretty = TRUE)
