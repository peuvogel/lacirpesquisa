args <- commandArgs(trailingOnly = TRUE)
output <- if (length(args)) args[[1]] else "src/features/advanced-analysis/testData/spatial-r.json"
observations <- list(A = 0, B = 1, C = 1, D = 3, E = 7, F = 11, G = 12, H = 10,
  ILHA = 2, J = 9, K = NA_real_, SEM_GEOMETRIA = 20)
adjacent <- list(A = c("B", "C"), B = c("A", "C"), C = c("A", "B", "D", "K"),
  D = c("C", "E"), E = c("D", "F"), F = c("E", "G", "H"), G = c("F", "H"),
  H = c("F", "G"), ILHA = character(), J = "K", K = c("C", "J"), OFF = character())
eligible <- intersect(names(observations)[is.finite(unlist(observations))], names(adjacent))
effective <- eligible[vapply(adjacent[eligible], function(ids) any(ids %in% eligible), logical(1))]
x <- unlist(observations[effective])
n <- length(x)
binary <- matrix(0, n, n, dimnames = list(effective, effective))
for (id in effective) binary[id, intersect(adjacent[[id]], effective)] <- 1
weights <- binary / rowSums(binary)
denominator <- mean((x - mean(x))^2)
z <- unname((x - mean(x)) / sqrt(denominator))
lag <- drop(weights %*% z)
local <- z * lag
global <- mean(local)
expected_global <- -1 / (n - 1)
expected_local <- -z^2 / (n - 1)

if (requireNamespace("spdep", quietly = TRUE)) {
  listw <- spdep::mat2listw(binary, style = "W")
  package_global <- spdep::moran(x, listw, n, sum(weights))$I
  package_local <- spdep::localmoran(x, listw, mlvar = TRUE, conditional = TRUE)
  stopifnot(
    isTRUE(all.equal(global, unname(package_global))),
    isTRUE(all.equal(unname(local), unname(package_local[, "Ii"]))),
    isTRUE(all.equal(expected_local, unname(package_local[, "E.Ii"])))
  )
} else {
  message("spdep ausente. A referência usa formas quadráticas em R base.")
}

permutations <- 127L
seed <- 22037
modulus <- 2147483647
range <- modulus - 1
state <- (seed %% range) + 1
draw <- function(limit) {
  accepted <- range - (range %% limit)
  repeat {
    state <<- (state * 48271) %% modulus
    if (state - 1 < accepted) return((state - 1) %% limit)
  }
}
as_extreme <- function(simulated, observed, expected) {
  abs(simulated - expected) + 32 * .Machine$double.eps *
    (abs(simulated) + abs(observed) + abs(expected)) >= abs(observed - expected)
}
global_permuted <- replicate(permutations, {
  reordered <- seq_len(n)
  for (i in n:2) {
    j <- draw(i) + 1L
    reordered[c(i, j)] <- reordered[c(j, i)]
  }
  values <- z[reordered]
  drop(crossprod(values, weights %*% values)) / n
})
local_permuted <- vapply(seq_len(n), function(focal) {
  replicate(permutations, {
    pool <- setdiff(seq_len(n), focal)
    size <- sum(binary[focal, ])
    for (i in seq_len(size)) {
      j <- i + draw(length(pool) - i + 1)
      pool[c(i, j)] <- pool[c(j, i)]
    }
    z[focal] * mean(z[pool[seq_len(size)]])
  })
}, numeric(permutations))
global_p <- (sum(as_extreme(global_permuted, global, expected_global)) + 1) / (permutations + 1)
local_p <- vapply(seq_len(n), function(i) {
  (sum(as_extreme(local_permuted[, i], local[i], expected_local[i])) + 1) / (permutations + 1)
}, numeric(1))

supply <- c(0, 0, 1, 4, 7)
shares <- supply / sum(supply)
result <- list(
  observations = lapply(names(observations), function(id) list(id = id, value = observations[[id]])),
  adjacency = list(grain = "regiao-saude", version = "sintetica-v1", neighbors = lapply(adjacent, as.list)),
  config = list(permutations = permutations, seed = seed),
  effective = effective,
  weights = lapply(seq_len(n), function(i) as.list(unname(weights[i, ]))),
  global = list(statistic = global, expected = expected_global, pValue = global_p),
  local = lapply(seq_len(n), function(i) list(
    id = effective[i], statistic = local[i], standardizedValue = z[i], spatialLag = lag[i],
    expected = expected_local[i], pValue = local_p[i], pAdjustedBh = p.adjust(local_p, "BH")[i]
  )),
  concentration = list(values = supply, total = sum(supply), gini = mean(abs(outer(supply, supply, "-"))) / (2 * mean(supply)),
    hhi = sum(shares^2), lorenz = c(0, cumsum(shares)))
)
jsonlite::write_json(result, output, auto_unbox = TRUE, na = "null", digits = 16, pretty = TRUE)
