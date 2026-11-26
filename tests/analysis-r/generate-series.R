args <- commandArgs(trailingOnly = TRUE)
output <- if (length(args)) args[[1]] else "src/features/advanced-analysis/testData/series-r.json"
if (length(args) > 1) {
  d <- read.csv(args[[2]])
} else {
  set.seed(7501)
  d <- data.frame(data_mes = seq(as.Date("2015-01-01"), by = "month", length.out = 132))
  time <- 0:131
  d$total_aih_sus_mes <- sample(700000:1000000, nrow(d))
  seasonal <- .13 * sin(2 * pi * time / 12) - .17 * cos(2 * pi * time / 12)
  linear <- -8.7 + .002 * time - .35 * (time >= 62) + .011 * pmax(0, time - 62) +
    .4 * (time >= 84) - .009 * pmax(0, time - 84) + seasonal
  d$aih_proc_traqueal <- rnbinom(length(time), mu = d$total_aih_sus_mes * exp(linear), size = 23)
}
date <- as.Date(d$data_mes)
month <- function(date) as.numeric(format(date, "%Y")) * 12 + as.numeric(format(date, "%m")) - 1
index <- month(date)
time <- index - min(index)
march <- index - month(as.Date("2020-03-01"))
january <- index - month(as.Date("2022-01-01"))
level1 <- as.numeric(march >= 0)
trend1 <- pmax(0, march)
level2 <- as.numeric(january >= 0)
trend2 <- pmax(0, january)
season_sin <- sin(2 * pi * time / 12)
season_cos <- cos(2 * pi * time / 12)
formula <- aih_proc_traqueal ~ time + level1 + trend1 + level2 + trend2 +
  season_sin + season_cos + offset(log(total_aih_sus_mes))
model <- glm(formula, family = poisson(), data = d)
nb <- MASS::glm.nb(formula, data = d, control = glm.control(maxit = 80))
residual <- residuals(model, type = "pearson")
spline_knots <- c(0, 30, 70, 110, max(time))
basis <- splines::ns(time, knots = spline_knots[2:4], Boundary.knots = range(spline_knots))
spline <- glm(aih_proc_traqueal ~ basis + offset(log(total_aih_sus_mes)), family = poisson(), data = d)
differences <- predict(basis, spline_knots) - matrix(predict(basis, 70), nrow = 5, ncol = 4, byrow = TRUE)
contrasts <- drop(differences %*% coef(spline)[-1])
se <- sqrt(rowSums((differences %*% vcov(spline)[-1, -1]) * differences))
data <- list(
  columns = c("data_mes", "aih_proc_traqueal", "total_aih_sus_mes"),
  rows = lapply(seq_len(nrow(d)), function(i) unname(as.character(c(format(date[i]), d$aih_proc_traqueal[i], d$total_aih_sus_mes[i])))),
  poisson = list(beta = unname(coef(model)), se = unname(sqrt(diag(vcov(model)))),
    hac = unname(sqrt(diag(sandwich::NeweyWest(model, lag = 3, prewhite = FALSE, adjust = FALSE)))),
    acf = as.numeric(acf(residual, plot = FALSE, lag.max = 12)$acf)[-1],
    dw = sum(diff(residual)^2) / sum(residual^2)),
  nb = list(beta = unname(coef(nb)), se = unname(sqrt(diag(vcov(nb)))), theta = nb$theta),
  spline = list(knots = spline_knots, reference = 70, contrast = contrasts, se = se)
)
jsonlite::write_json(data, output, auto_unbox = TRUE, digits = 15, pretty = TRUE)
