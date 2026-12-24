#include "comm.h"
extern int lab_model_ready(NNR a);
static NNR engine;
static double in[512],out[512],io[256];
int nr_init(double floor_db){if(engine)destroy_nnr(engine);engine=create_nnr(1,0,256,in,out,48000,floor_db,0);if(!engine)return -1;if(!lab_model_ready(engine)){destroy_nnr(engine);engine=0;return -2;}return getDelay_nnr(engine);}
double* nr_buffer(void){return io;}
void nr_process(void){for(int i=0;i<256;i++)in[2*i]=in[2*i+1]=io[i];xnnr(engine,0);for(int i=0;i<256;i++)io[i]=out[2*i];}
void nr_close(void){if(engine)destroy_nnr(engine);engine=0;}
