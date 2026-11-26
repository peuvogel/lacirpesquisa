#!/usr/bin/env Rscript
# Synthetic fixture. The GEE reference solves with explicit working-correlation matrices.
set.seed(61830)
sizes <- sample(3:14, 51, replace = TRUE)
group <- rep(seq_along(sizes), sizes)
x <- rnorm(length(group))
exposed <- as.integer(group %% 2L == 0L)
patient <- rbinom(length(group), 1, .4)
random <- rep(rnorm(length(sizes), sd = 1.1), sizes)
y <- rbinom(length(group), 1, plogis(-.75 + .6 * x - .35 * patient + .5 * exposed + random))
data <- data.frame(y, x, patient, exposed, group)
X <- model.matrix(y ~ x + patient + exposed, data)
indices <- split(seq_len(nrow(data)), group)
fit <- lme4::glmer(y ~ x + patient + exposed + (1 | group), data,
  family = binomial(), nAGQ = 17, control = lme4::glmerControl(optimizer = "bobyqa", optCtrl = list(rhoend = 1e-10)))
independent <- glm(y ~ x + patient + exposed, data, family = binomial(), control = glm.control(epsilon = 1e-12))

gee <- function(correlated) {
  p <- ncol(X)
  beta <- unname(coef(independent))
  for (iteration in seq_len(100L)) {
    mu <- drop(plogis(X %*% beta))
    sd <- sqrt(mu * (1 - mu))
    r <- (y - mu) / sd
    alpha <- if (correlated) sum(vapply(indices, function(i) sum(combn(r[i], 2, prod)), 0)) /
      sum(choose(sizes, 2)) else 0
    H <- B <- matrix(0, p, p)
    total <- numeric(p)
    for (i in indices) {
      weights <- matrix(alpha, length(i), length(i))
      diag(weights) <- 1
      D <- X[i, , drop = FALSE] * sd[i]
      U <- crossprod(D, solve(weights, r[i]))
      H <- H + crossprod(D, solve(weights, D))
      B <- B + tcrossprod(U)
      total <- total + drop(U)
    }
    delta <- drop(solve(H, total))
    if (max(abs(delta)) < 1e-12) break
    beta <- beta + delta
  }
  V <- solve(H) %*% B %*% solve(H)
  list(beta = beta, alpha = alpha, covariance = V)
}
geei <- gee(FALSE)
some <- sandwich::vcovCL(independent, cluster = group, type = "HC0", cadjust = FALSE)
stopifnot(max(abs(some - geei$covariance)) < 1e-8)
out <- list(
  input = list(y = y, matrix = X, terms = colnames(X), clusters = as.character(group)),
  mixed = list(beta = unname(lme4::fixef(fit)), covariance = as.matrix(vcov(fit)),
    stdDev = unname(attr(lme4::VarCorr(fit)$group, "stddev")), logLikelihood = as.numeric(logLik(fit))),
  gee = gee(TRUE), independent = geei
)
args <- commandArgs(trailingOnly = TRUE)
target <- if (length(args)) args[[1]] else "src/features/advanced-analysis/testData/clustered-r.json"
jsonlite::write_json(out, target, auto_unbox = TRUE, digits = 16)
