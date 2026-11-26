args <- commandArgs(trailingOnly = TRUE)
output <- if (length(args)) args[[1]] else "src/features/advanced-analysis/testData/panel-r.json"
if (length(args) > 1) {
  raw <- openxlsx::read.xlsx(args[[2]], sheet = "dados")
  d <- data.frame(
    municipality = raw[[args[[3]]]], year = raw$ano, exposure = raw[[args[[4]]]],
    population = raw$populacao, events = raw[[args[[5]]]]
  )
  d <- na.omit(d)
} else {
  set.seed(240027)
  d <- expand.grid(municipality = paste0("M", seq_len(22)), year = 2014:2024)
  d$population <- sample(seq(5000, 90000, by = 25), nrow(d))
  d$exposure <- runif(nrow(d), -2, 2)
  intercept <- rnorm(length(unique(d$municipality)), 0, 0.3)
  year_shock <- rnorm(length(unique(d$year)), 0, 0.2)
  mean <- exp(-8.5 + intercept[factor(d$municipality)] + year_shock[factor(d$year)] + 0.45 * d$exposure)
  d$events <- rpois(nrow(d), d$population * mean)
  d$events[d$municipality == "M1"] <- 0
  d <- rbind(d, data.frame(municipality = "isolated", year = 2014, population = 1000, exposure = 5, events = 3))
}
cluster_ssc <- fixest::ssc(K.adj = FALSE, G.adj = TRUE)
fit <- fixest::fepois(events ~ exposure | municipality + year, data = d, offset = ~log(population),
  vcov = ~municipality, ssc = cluster_ssc, notes = FALSE)
reference <- list(
  columns = names(d),
  rows = lapply(seq_len(nrow(d)), function(i) as.character(unlist(d[i, ], use.names = FALSE))),
  beta = unname(coef(fit)[1]), se = unname(fixest::se(fit)[1]), analyzed = nobs(fit),
  events = sum(fit$y), deviance = fit$deviance
)
jsonlite::write_json(reference, output, auto_unbox = TRUE, digits = 15, pretty = TRUE)
