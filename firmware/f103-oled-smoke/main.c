/* Standalone OLED bring-up. PB8=SCL, PB9=SDA, external 3.3V pull-ups.
 * SSD1306 128x64 initialization is a compatibility trial, NOT chip identification.
 * HSI reset clock 8MHz. No HAL, no Agent-generated board contract.
 */
#include <stdint.h>
#define R(a) (*(volatile uint32_t *)(a))
#define BSRR R(0x40010C10u)
#define IDR R(0x40010C08u)
#define SCL (1u << 8)
#define SDA (1u << 9)
typedef struct {
    uint32_t magic, stage, error, count, address, frames, idle, heartbeat;
    uint32_t ack[4];
} Diagnostics;
volatile Diagnostics oled_diag;
static uint8_t frame[1024];

static void delay(void) { volatile uint32_t n; for (n=0; n<30; ++n) {} }
static void wait_ms(uint32_t ms) {
    while (ms--) { R(0xE000E018u)=0; while (!(R(0xE000E010u)&(1u<<16))) {} }
}
static void line(uint32_t pin, int high) { BSRR=high?pin:(pin<<16); delay(); }
static int clock_high(void) {
    uint32_t n=1000;
    line(SCL,1);
    while (!(IDR&SCL) && --n) {}
    if (!n) { oled_diag.error=2; return 0; }
    delay(); return 1;
}
static int start(void) {
    line(SDA,1);
    if (!clock_high()) return 0;
    if (!(IDR&SDA)) { oled_diag.error=1; return 0; }
    line(SDA,0); line(SCL,0); return 1;
}
static int stop(void) {
    line(SCL,0); line(SDA,0);
    if (!clock_high()) { line(SDA,1); return 0; }
    line(SDA,1); return 1;
}
static int byte_out(uint8_t value) {
    uint32_t i; int ack;
    for (i=0;i<8;++i) {
        line(SDA,(value&0x80)!=0); value<<=1;
        if (!clock_high()) return 0;
        line(SCL,0);
    }
    line(SDA,1);
    if (!clock_high()) return 0;
    ack=(IDR&SDA)==0; line(SCL,0); return ack;
}
static int send(uint8_t control,const uint8_t *data,uint32_t len) {
    uint32_t i; int ok=start();
    if (ok) ok=byte_out((uint8_t)(oled_diag.address<<1));
    if (ok) ok=byte_out(control);
    for (i=0;ok && i<len;++i) ok=byte_out(data[i]);
    if (!stop()) ok=0;
    if (!ok && !oled_diag.error) oled_diag.error=3;
    return ok;
}
/* Original compact column glyphs for this diagnostic screen only. */
static const char chars[]="PIN2CODE LK0123456789";
static const uint8_t glyphs[][5]={
 {127,9,9,9,6},{0,65,127,65,0},{127,2,4,8,127},{98,81,73,73,70},
 {62,65,65,65,34},{62,65,65,65,62},{127,65,65,34,28},{127,73,73,73,65},
 {0,0,0,0,0},{127,64,64,64,64},{127,8,20,34,65},
 {62,81,73,69,62},{0,66,127,64,0},{98,81,73,73,70},{34,65,73,73,54},
 {24,20,18,127,16},{39,69,69,69,57},{60,74,73,73,48},{1,113,9,5,3},
 {54,73,73,73,54},{6,73,73,41,30}
};
static void text(uint32_t page,uint32_t x,const char *s) {
    uint32_t i,j;
    while (*s && x+5<128) {
        for (i=0;chars[i] && chars[i]!=*s;++i) {}
        if (chars[i]) for(j=0;j<5;++j) frame[page*128+x+j]=glyphs[i][j];
        x+=6; ++s;
    }
}
static int display(void) {
    uint32_t p,x,n=oled_diag.frames; char digits[6]; uint8_t cmd[3];
    for(x=0;x<1024;++x) frame[x]=0;
    text(1,20,"PIN2CODE"); text(3,20,"OLED OK");
    digits[5]=0;
    for(x=5;x>0;--x) { digits[x-1]=(char)('0'+n%10); n/=10; }
    text(5,20,digits);
    for(x=0;x<128;++x) { frame[x]|=1; frame[896+x]|=128; }
    for(p=0;p<8;++p) {
        frame[p*128]=255; frame[p*128+127]=255;
        cmd[0]=(uint8_t)(0xB0|p); cmd[1]=0; cmd[2]=0x10;
        if (!send(0,cmd,3) || !send(0x40,&frame[p*128],128)) return 0;
    }
    ++oled_diag.frames; return 1;
}
int main(void) {
    uint32_t a; int ack;
    const uint8_t init[]={0xAE,0xD5,0x80,0xA8,0x3F,0xD3,0,0x40,
        0x8D,0x14,0x20,0x02,0xA1,0xC8,0xDA,0x12,0x81,0x3F,
        0xD9,0xF1,0xDB,0x40,0xA4,0xA6};
    const uint8_t on=0xAF;
    oled_diag.magic=0x4F4C4544; oled_diag.stage=1;
    R(0x40021018u)|=(1u<<3)|(1u<<4); (void)R(0x40021018u);
    BSRR=SCL|SDA;
    /* PB8/PB9 use CRH fields 0/1; software I2C needs no AFIO remap. */
    R(0x40010C04u)=(R(0x40010C04u)&0xFFFFFF00u)|0x66u;
    R(0x40011010u)=1u<<13;
    R(0x40011004u)=(R(0x40011004u)&~(15u<<20))|(6u<<20);
    R(0xE000E014u)=7999; R(0xE000E018u)=0; R(0xE000E010u)=5;
    wait_ms(100); oled_diag.idle=(IDR>>8)&3;
    /* A powered slave may be holding SDA after an interrupted transaction.
     * Release up to nine clock pulses, then STOP; never drive either line high.
     */
    if (oled_diag.idle==1) {
        for(a=0;a<9 && !(IDR&SDA);++a) {
            line(SCL,0); if(!clock_high()) break;
        }
        (void)stop();
        oled_diag.idle=(IDR>>8)&3;
    }
    if (oled_diag.idle!=3) oled_diag.error=1;
    for(a=8; a<0x78 && !oled_diag.error; ++a) {
        ack=start(); if(ack) ack=byte_out((uint8_t)(a<<1));
        if(!stop()) break;
        if(ack) { ++oled_diag.count; oled_diag.address=a; oled_diag.ack[a/32]|=1u<<(a%32); }
    }
    oled_diag.stage=2;
    if(!oled_diag.error && (oled_diag.count!=1 || (oled_diag.address!=0x3C && oled_diag.address!=0x3D))) oled_diag.error=4;
    if(!oled_diag.error && send(0,init,sizeof(init)) && display() && send(0,&on,1)) oled_diag.stage=3;
    for(;;) {
        wait_ms(500); ++oled_diag.heartbeat;
        R(0x40011010u)=(oled_diag.heartbeat&1)?(1u<<29):(1u<<13);
        if(!oled_diag.error) (void)display();
    }
}
