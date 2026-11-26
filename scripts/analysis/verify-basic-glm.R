library(jsonlite)
for (name in c('poisson', 'logistica', 'binomial-negativa')) {
 path <- paste0('src/test/fixtures/jasp/', name, '-exemplo.golden.json')
 g <- fromJSON(path, simplifyVector=FALSE)
 y <- unlist(g$input$y); X <- do.call(rbind, lapply(g$input$design$matrix, unlist))
 d <- data.frame(y=y, x=X[,2])
 fit <- if (name == 'binomial-negativa') MASS::glm.nb(y ~ x, data=d, control=glm.control(epsilon=1e-12, maxit=200)) else glm(y ~ x, data=d, family=if(name=='logistica') binomial() else poisson(), control=glm.control(epsilon=1e-12,maxit=200))
 b <- coef(summary(fit))
 e <- g$expected
 if(name=='logistica') { e$interceptOr<-unname(exp(coef(fit)[1]));e$idadeOr<-unname(exp(coef(fit)[2]));e$idadeP<-b[2,4] }
 else { e$interceptBeta<-unname(coef(fit)[1]);e$slopeBeta<-unname(coef(fit)[2]);e$pearsonChi2<-sum(residuals(fit,type='pearson')^2);e$dfResid<-df.residual(fit)
 if(name=='poisson') { e$slopeP<-b[2,4];e$overdispersionRatio<-e$pearsonChi2/e$dfResid } else e$theta<-fit$theta }
 e$coefficients <- unname(b)
 e$deviance <- deviance(fit)
 g$expected<-e;g$source<-paste('R',getRversion(),if(name=='binomial-negativa') 'MASS::glm.nb ML NB2' else 'stats::glm');
 write_json(g,path,auto_unbox=TRUE,pretty=TRUE,digits=16)
 cat(name,': beta=',coef(fit),'SE=',b[,2],if(name=='binomial-negativa') paste('theta=',fit$theta) else '', '\n')
}
