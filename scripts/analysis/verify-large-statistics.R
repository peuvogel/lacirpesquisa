#!/usr/bin/env Rscript
# R oracle for src/test/largeDataset.ts. Run from the repository root.
state <- 20261120
uniform <- function() {
  state <<- (1664525 * state + 1013904223) %% 4294967296
  (state + 0.5) / 4294967296
}
n <- 20000L
d <- as.data.frame(t(vapply(0:(n-1L), function(i) {
  x <- uniform() * 4 - 2; z <- i %% 2
  noise <- sqrt(-2 * log(uniform())) * cos(2 * pi * uniform())
  value <- 1 + 0.15 * x + 0.04 * z + noise
  binary <- as.numeric(uniform() < plogis(-0.4 + 0.3 * x - 0.1 * z))
  mu <- exp(0.3 + 0.1 * x + 0.05 * z)
  count <- 0; product <- uniform()
  while(product > exp(-mu)) { count <- count + 1; product <- product * uniform() }
  failure <- mu / (2 + mu)
  negative <- floor(log(uniform()) / log(failure)) + floor(log(uniform()) / log(failure))
  c(x=x,z=z,value=value,binary=binary,count=count,negative=negative)
}, numeric(6))))
d$group <- factor(paste0('G', (0:(n-1L)) %% 4))
extract <- function(fit) list(coefficients=unname(coef(summary(fit))),deviance=deviance(fit), theta=fit$theta)
welch <- t.test(d$value[d$z==0],d$value[d$z==1])
mann <- wilcox.test(d$value[d$z==0],d$value[d$z==1], exact=FALSE, correct=TRUE)
out <- list(n=n, source=paste('R',getRversion()),
  logistic=extract(glm(binary~x+z,data=d,family=binomial())),
  poisson=extract(glm(count~x+z,data=d,family=poisson())),
  negative=extract(MASS::glm.nb(negative~x+z,data=d,control=glm.control(epsilon=1e-11,maxit=150))),
  linear=extract(lm(value~x+z,data=d)),
  pearson=unname(cor.test(d$x,d$value)$estimate), spearman=unname(cor.test(d$x,d$value,method='spearman',exact=FALSE)$estimate),
  welch=list(t=unname(welch$statistic),df=unname(welch$parameter),p=welch$p.value),
  mann=list(u=unname(mann$statistic),p=mann$p.value),
  anova=unname(summary(aov(value~group,data=d))[[1]][1,'F value']),
  kruskal=unname(kruskal.test(value~group,data=d)$statistic))
jsonlite::write_json(out,'src/test/fixtures/large-statistics-r.json',auto_unbox=TRUE,pretty=TRUE,digits=16,null='null')
