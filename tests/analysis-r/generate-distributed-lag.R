#!/usr/bin/env Rscript
# Independent R spline parameterization for exposure-by-lag contrasts.
args <- commandArgs(trailingOnly = TRUE)
target <- if (length(args)) args[[1]] else "src/features/advanced-analysis/testData/distributed-lag-r.json"
real <- length(args) > 1L
if (real) {
  data <- read.csv(args[[2]], colClasses = c(codmun6 = "character", estrato = "character"))
  columns <- grep("^pm25_lag[0-9]+$", names(data), value = TRUE)
  H <- as.matrix(data[columns])
  y <- data$hospitalizacoes
  groups <- data$estrato
  cluster <- data$codmun6
  knots <- unname(quantile(H, c(.05,.5,.95)))
  reference <- knots[2]
  comparison <- unname(quantile(H,.9))
} else {
  set.seed(17823)
  n <- 390
  H <- matrix(runif(n * 8,1,25), nrow = n)
  groups <- rep(sprintf("g%03d", 1:65), each=6)
  cluster <- rep(sprintf("m%03d", 1:32), length.out=n)
  y <- rpois(n, exp(.4 + .4*sin(H[,2]/8) + .24*cos(H[,4]/8) + rep(rnorm(65,0,.18),each=6)))
  knots <- c(3,10,20)
  reference <- 10
  comparison <- 14
}
lags <- 0:(ncol(H)-1L)
lagKnots <- c(0,max(1L,round(max(lags)/3)),max(lags))
x <- splines::ns(as.vector(H),knots=knots[-c(1, length(knots))],Boundary.knots=range(knots))
center <- drop(predict(x, reference))
X <- sweep(x,2,center)
L <- splines::ns(lags,knots=lagKnots[2],Boundary.knots=range(lagKnots),intercept=TRUE)
Z <- matrix(0, nrow(H), ncol(X)*ncol(L))
for(i in seq_along(lags)) {
  ids <- (i-1)*nrow(H)+seq_len(nrow(H))
  for(j in seq_len(ncol(X))) {
    a <- (j-1L)*ncol(L)+seq_len(ncol(L))
    Z[,a] <- Z[,a] + X[ids,j] %o% L[i,]
  }
}
colnames(Z) <- paste0("s", seq_len(ncol(Z)))
d <- data.frame(y,groups,cluster,Z)
f <- as.formula(paste("y ~", paste(colnames(Z), collapse="+"), "| groups"))
fit <- fixest::fepois(f, d, vcov=~cluster, ssc=fixest::ssc(K.adj=FALSE,G.adj=TRUE),
  glm.tol=1e-12, fixef.tol=1e-11, notes=FALSE)
stopifnot(length(coef(fit)) == ncol(Z))
contrast <- function(value, lag) {
  m <- drop(predict(x, value)) - center
  b <- as.vector(t(outer(m,lag)))
  s <- sqrt(drop(crossprod(b,vcov(fit)%*%b)))
  estimate <- sum(b*coef(fit))
  c(estimate, estimate-qnorm(.975)*s, estimate+qnorm(.975)*s)
}
result <- list(
  plan = list(exposureKnots=knots,lagKnots=lagKnots,reference=reference,contrast=comparison),
  analyzed = nobs(fit),
  byLag = t(vapply(seq_along(lags),function(i) contrast(comparison,L[i,]),numeric(3L))),
  cumulative = contrast(comparison,colSums(L))
)
if (!real) result$input <- list(histories=H,y=y,groups=groups,cluster=cluster)
jsonlite::write_json(result,target,auto_unbox=TRUE,digits=16)
