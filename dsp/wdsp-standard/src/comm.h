#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <stdint.h>
#include "fftw3.h"
#define __declspec(x)
#define PORT
#define _aligned_free free
#define dprintf(...) fprintf(stderr,__VA_ARGS__)
static inline void* malloc0(size_t n){return calloc(1,n);}
typedef double complex[2];
#include "nnr.h"
#include "nnio.h"
