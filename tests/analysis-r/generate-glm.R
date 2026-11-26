#!/usr/bin/env Rscript
# Synthetic inputs only. Run from the repository root.
set.seed(20261117)
n <- 72L
x <- rep(seq(-1, 1, length.out = 9L), 8L)
z <- rep(c(0, 1, 1, 0), length.out = n)
group <- rep(letters[1:12], each = 6L)
exposure <- rep(c(0.5, 1, 2, 4), each = 3L, length.out = n)
X <- model.matrix(~ x * z)
eta <- drop(X %*% c(0.5, 0.32, -0.45, 0.25))
logistic <- rbinom(n, 1, plogis(eta))
trials <- rep(4:9, length.out = n)
grouped <- rbinom(n, trials, plogis(eta))
poisson <- rpois(n, exposure * exp(eta))
negative <- rnbinom(n, size = 1.3, mu = exposure * exp(eta))

fixture <- function(name, model, fit, y, variance = "model", offset = NULL, trials = NULL) {
  input <- list(model = model, terms = colnames(X), matrix = X, y = y, variance = variance)
  if (!is.null(offset)) input$offset <- offset
  if (!is.null(trials)) input$trials <- trials
  cov <- switch(variance,
    model = vcov(fit),
    hc0 = sandwich::vcovHC(fit, type = "HC0"),
    cluster = sandwich::vcovCL(fit, cluster = group, type = "HC0", cadjust = TRUE)
  )
  if (variance == "cluster") input$clusters <- group
  se <- sqrt(diag(cov))
  statistic <- abs(coef(fit) / se)
  p <- if (model == "quasi-binomial" && variance == "model") 2 * pt(-statistic, df.residual(fit)) else 2 * pnorm(-statistic)
  list(name = name, input = input, beta = coef(fit), se = se,
       p = p, deviance = deviance(fit),
       theta = if (is.null(fit$theta)) NULL else unname(fit$theta),
       fitted = if (is.null(trials)) fitted(fit) else fitted(fit) * trials)
}

control <- glm.control(epsilon = 1e-11, maxit = 150)
out <- list(
  fixture("logística por hospital com vcovCL", "logistic",
          glm(logistic ~ x * z, family = binomial(), control = control), logistic, "cluster"),
  fixture("Poisson com offset e HC0", "poisson",
          glm(poisson ~ x * z + offset(log(exposure)), family = poisson(), control = control),
          poisson, "hc0", offset = log(exposure)),
  fixture("binomial de sucessos e tentativas", "binomial",
          glm(cbind(grouped, trials - grouped) ~ x * z, family = binomial(), control = control),
          grouped, trials = trials),
  fixture("quase-binomial com dispersão e teste t", "quasi-binomial",
          glm(cbind(grouped, trials - grouped) ~ x * z, family = quasibinomial(), control = control),
          grouped, trials = trials),
  fixture("binomial negativa NB2 por máxima verossimilhança", "negative-binomial",
          MASS::glm.nb(negative ~ x * z + offset(log(exposure)), control = control),
          negative, offset = log(exposure))
)
output <- commandArgs(trailingOnly = TRUE)
target <- if (length(output)) output[1L] else "src/features/advanced-analysis/testData/glm-r.json"
dir.create(dirname(target), recursive = TRUE, showWarnings = FALSE)
jsonlite::write_json(out, target, auto_unbox = TRUE, digits = 16, null = "null")
