#!/usr/bin/env Rscript
set.seed(9125)
n <- 75
d <- data.frame(x = runif(n, -1, 3), z = rnorm(n), cluster = rep(1:15, each = 5))
d$y <- 2.3 + 1.4 * d$x - .8 * d$z + rnorm(n, sd = 1 + abs(d$x) / 2)
fit <- lm(y ~ x + z, data = d)
x <- model.matrix(fit)
bread <- solve(crossprod(x))
scores <- x * residuals(fit)
groups <- rowsum(scores, d$cluster)
covs <- list(model = vcov(fit), hc0 = bread %*% crossprod(scores) %*% bread,
  cluster = bread %*% crossprod(groups) %*% bread * 15 / 14)
reference <- lapply(names(covs), function(kind) {
  cov <- covs[[kind]]
  df <- if (kind == "cluster") 14 else df.residual(fit)
  se <- sqrt(diag(cov))
  list(kind = kind, beta = unname(coef(fit)), covariance = unname(cov),
    p = unname(2 * pt(-abs(coef(fit) / se), df = df)),
    ci = unname(cbind(coef(fit) - qt(.975, df) * se, coef(fit) + qt(.975, df) * se)))
})
lx <- seq(.35, .94, length.out = 30)
ly <- 3 + 19 * lx^2 + sin(seq_along(lx)) * 1.8
lo <- loess(ly ~ lx, span = .75, degree = 1, control = loess.control(surface = "direct", statistics = "exact"))
loess_ref <- list(x = lx, y = ly, at = c(.36, .51, .7, .9), fitted = unname(predict(lo, data.frame(lx = c(.36,.51,.7,.9)))))
fisher_cases <- list(c(1, 9, 11, 3), c(0, 83, 6, 25), c(20, 1200, 24, 1600), c(12, 15, 9, 14))
out <- list(linear = list(matrix = unname(x), y = d$y, clusters = as.character(d$cluster),
    terms = colnames(x), reference = reference),
  loess = loess_ref,
  fisher = lapply(fisher_cases, function(cells) list(cells = cells, p = fisher.test(matrix(cells, nrow = 2, byrow = TRUE))$p.value)))
args <- commandArgs(TRUE)
jsonlite::write_json(out, if (length(args)) args[[1]] else "src/features/advanced-analysis/testData/summary-r.json",
  auto_unbox = TRUE, digits = 16, na = "null")
