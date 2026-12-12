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
    uint32_t failures, retries, recoveries, last_error;
    uint32_t displayed_value, payload_bytes;
} Diagnostics;
volatile Diagnostics oled_diag;
static uint8_t frame[1024];

#ifdef PIN2CODE_BUTTON
volatile uint32_t button_count, button_down, button_resets;
#ifdef PIN2CODE_PAGES
enum { TIMER_PAGE, COUNT_PAGE, STATUS_PAGE };
volatile uint32_t active_page, paused, timer_ms, show_recovery, revision;
static volatile uint32_t failure_base, recovery_base;
static uint32_t drawn_revision;
static void page_action(int reset) {
    if (active_page==TIMER_PAGE) {
        if (reset) timer_ms=0;
        else paused^=1;
    } else if (active_page==COUNT_PAGE) {
        if (reset) button_count=0;
        else ++button_count;
    } else if (reset) {
        failure_base=oled_diag.failures;
        recovery_base=oled_diag.recoveries;
    } else show_recovery^=1;
    ++revision;
}
#endif
static void sample_button(uint32_t pressed) {
    static uint32_t changes, held;
#ifdef PIN2CODE_PAGES
    static uint32_t pending;
    if (!button_down && pending && !--pending) {
        active_page=(active_page+1)%3;
        ++revision;
    }
#endif
    if (pressed!=button_down) {
        if (++changes<20) return;
        changes=0;
        button_down=pressed;
        if (pressed) held=20;
        else if (held<2000) {
#ifdef PIN2CODE_PAGES
            if (pending) { pending=0; page_action(0); }
            else pending=350;
#else
            ++button_count;
#endif
        }
        return;
    }
    changes=0;
    if (pressed && held<2000 && ++held==2000) {
#ifdef PIN2CODE_PAGES
        pending=0;
        page_action(1);
#else
        button_count=0;
#endif
        ++button_resets;
    }
}
#endif
#ifdef PIN2CODE_LED_MS
static volatile uint32_t milliseconds, seconds;
void SysTick_Handler(void) {
    static uint32_t subsecond, led_ticks, led_on;
    ++milliseconds;
#ifdef PIN2CODE_PAGES
    if (!paused && ++timer_ms%1000==0) ++revision;
#endif
#ifdef PIN2CODE_BUTTON
    sample_button((R(0x40010808u)&1u)==0);
#endif
    if (++subsecond==1000) { subsecond=0; ++seconds; }
    if (++led_ticks==PIN2CODE_LED_MS) {
        led_ticks=0; led_on^=1;
        R(0x40011010u)=led_on?(1u<<29):(1u<<13);
    }
}
#endif
static void delay(void) { volatile uint32_t n; for (n=0; n<30; ++n) {} }
#ifndef PIN2CODE_LED_MS
static void wait_ms(uint32_t ms) {
    while (ms--) { R(0xE000E018u)=0; while (!(R(0xE000E010u)&(1u<<16))) {} }
}
#endif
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
static const char chars[]="PIN2CODE LK0123456789SYRT";
static const uint8_t glyphs[][5]={
 {127,9,9,9,6},{0,65,127,65,0},{127,2,4,8,127},{98,81,73,73,70},
 {62,65,65,65,34},{62,65,65,65,62},{127,65,65,34,28},{127,73,73,73,65},
 {0,0,0,0,0},{127,64,64,64,64},{127,8,20,34,65},
 {62,81,73,69,62},{0,66,127,64,0},{98,81,73,73,70},{34,65,73,73,54},
 {24,20,18,127,16},{39,69,69,69,57},{60,74,73,73,48},{1,113,9,5,3},
 {54,73,73,73,54},{6,73,73,41,30},{38,73,73,73,50},{3,4,120,4,3},
 {127,9,25,41,70},{1,1,127,1,1}
};
static void text(uint32_t page,uint32_t x,const char *s) {
    uint32_t i,j;
    while (*s && x+5<128) {
        for (i=0;chars[i] && chars[i]!=*s;++i) {}
        if (chars[i]) for(j=0;j<5;++j) frame[page*128+x+j]=glyphs[i][j];
        x+=6; ++s;
    }
}
static int send_span(uint32_t page,uint32_t column,uint32_t length) {
    uint8_t cmd[3];
    cmd[0]=(uint8_t)(0xB0|page);
    cmd[1]=(uint8_t)(column&15);
    cmd[2]=(uint8_t)(0x10|(column>>4));
    return send(0,cmd,3) && send(0x40,&frame[page*128+column],length);
}
static int display(void) {
    static char previous[10];
    uint32_t p,x,n,value,width,first,last,bytes;
    char digits[11];
#ifdef PIN2CODE_PAGES
    static const char *const labels[]={"SEC ","STOP","KEY ","ERR ","REC "};
    static uint32_t old_label;
    uint32_t label, snapshot, label_bytes=0;
    do {
        snapshot=revision;
        if (active_page==TIMER_PAGE) { label=paused; value=timer_ms/1000; }
        else if (active_page==COUNT_PAGE) { label=2; value=button_count; }
        else {
            label=3+show_recovery;
            value=show_recovery ? oled_diag.recoveries-recovery_base : oled_diag.failures-failure_base;
        }
    } while(snapshot!=revision);
    width=10;
#elif defined(PIN2CODE_BUTTON)
    value=button_count; width=10;
#elif defined(PIN2CODE_UPTIME)
    value=seconds; width=10;
#else
    value=oled_diag.frames; width=5;
#endif
    n=value; x=width;
    digits[x]=0;
    for(;x>0;--x) { digits[x-1]=(char)('0'+n%10); n/=10; }
    if (oled_diag.stage==3) {
        for(first=0;first<width && digits[first]==previous[first];++first) {}
#ifdef PIN2CODE_PAGES
        if (label!=old_label) {
            text(3,20,labels[label]);
            label_bytes=23;
            if (!send_span(3,20,label_bytes)) return 0;
        } else if (first==width) { drawn_revision=snapshot; return 1; }
#else
        if (first==width) return 1;
#endif
        bytes=0;
        if (first<width) {
            for(last=width-1;last>first && digits[last]==previous[last];--last) {}
            text(5,20,digits);
            bytes=(last-first)*6+5;
            if (!send_span(5,20+first*6,bytes)) return 0;
        }
    } else {
        /* A reconnect invalidates all display RAM, even if the digits match. */
        for(x=0;x<1024;++x) frame[x]=0;
        text(1,20,"PIN2CODE");
#ifdef PIN2CODE_PAGES
        text(3,20,labels[label]);
#elif defined(PIN2CODE_BUTTON)
        text(3,20,"KEY");
#elif defined(PIN2CODE_UPTIME)
        text(3,20,"SEC");
#else
        text(3,20,"OLED OK");
#endif
        text(5,20,digits);
        for(x=0;x<128;++x) { frame[x]|=1; frame[896+x]|=128; }
        for(p=0;p<8;++p) {
            frame[p*128]=255; frame[p*128+127]=255;
            if (!send_span(p,0,128)) return 0;
        }
        bytes=1024;
    }
    for(x=0;x<width;++x) previous[x]=digits[x];
    oled_diag.displayed_value=value;
#ifdef PIN2CODE_PAGES
    bytes+=label_bytes;
    old_label=label;
    drawn_revision=snapshot;
#endif
    oled_diag.payload_bytes=bytes;
    ++oled_diag.frames; return 1;
}
static void initialize_display(void) {
    uint32_t a; int ack;
    const uint8_t init[]={0xAE,0xD5,0x80,0xA8,0x3F,0xD3,0,0x40,
        0x8D,0x14,0x20,0x02,0xA1,0xC8,0xDA,0x12,0x81,0x3F,
        0xD9,0xF1,0xDB,0x40,0xA4,0xA6};
    const uint8_t on=0xAF;
    oled_diag.stage=1; oled_diag.error=0;
    oled_diag.count=0; oled_diag.address=0;
    for(a=0;a<4;++a) oled_diag.ack[a]=0;
    line(SDA,1);
    (void)clock_high();
    oled_diag.idle=(IDR>>8)&3;
    /* A powered slave may be holding SDA after an interrupted transaction.
     * Release up to nine clock pulses, then STOP; never drive either line high.
     */
    if (!oled_diag.error && oled_diag.idle==1) {
        for(a=0;a<9 && !(IDR&SDA);++a) {
            line(SCL,0); if(!clock_high()) break;
        }
        (void)stop();
        oled_diag.idle=(IDR>>8)&3;
    }
    if (!oled_diag.error && oled_diag.idle!=3) oled_diag.error=1;
    for(a=8; a<0x78 && !oled_diag.error; ++a) {
        ack=start(); if(ack) ack=byte_out((uint8_t)(a<<1));
        if(!stop()) break;
        if(ack) { ++oled_diag.count; oled_diag.address=a; oled_diag.ack[a/32]|=1u<<(a%32); }
    }
    oled_diag.stage=2;
    if(!oled_diag.error && (oled_diag.count!=1 || (oled_diag.address!=0x3C && oled_diag.address!=0x3D))) oled_diag.error=4;
    if(!oled_diag.error && send(0,init,sizeof(init)) && display() && send(0,&on,1)) oled_diag.stage=3;
}

/* One call per heartbeat. Retry after 1, 2, then at most 4 seconds. */
static void service_display(void) {
    static uint32_t ticks, backoff=2;
    if (oled_diag.stage==3) {
        if (display()) return;
    } else {
        if (ticks && --ticks) return;
        if (oled_diag.error) ++oled_diag.retries;
        initialize_display();
        if (oled_diag.stage==3) {
            if (oled_diag.error==0 && oled_diag.failures) ++oled_diag.recoveries;
            backoff=2;
            return;
        }
    }
    oled_diag.stage=2;
    ++oled_diag.failures;
    oled_diag.last_error=oled_diag.error;
    ticks=backoff;
    if (backoff<8) backoff*=2;
}

int main(void) {
#ifdef PIN2CODE_LED_MS
    uint32_t last;
#endif
    oled_diag.magic=0x4F4C4544;
#ifdef PIN2CODE_BUTTON
    /* PA0 input with internal pull-up, normally open switch to ground. */
    R(0x40021018u)|=1u<<2; (void)R(0x40021018u);
    R(0x40010810u)=1u;
    R(0x40010800u)=(R(0x40010800u)&~15u)|8u;
#endif
    R(0x40021018u)|=(1u<<3)|(1u<<4); (void)R(0x40021018u);
    BSRR=SCL|SDA;
    /* PB8/PB9 use CRH fields 0/1; software I2C needs no AFIO remap. */
    R(0x40010C04u)=(R(0x40010C04u)&0xFFFFFF00u)|0x66u;
    R(0x40011010u)=1u<<13;
    R(0x40011004u)=(R(0x40011004u)&~(15u<<20))|(6u<<20);
#ifdef PIN2CODE_LED_MS
    R(0xE000E014u)=7999; R(0xE000E018u)=0; R(0xE000E010u)=7;
    while (milliseconds<100) {}
    last=milliseconds;
    service_display();
    for(;;) {
        if ((uint32_t)(milliseconds-last)<500) {
#ifdef PIN2CODE_PAGES
            if (oled_diag.stage==3 && revision!=drawn_revision) service_display();
#elif defined(PIN2CODE_BUTTON)
            if (oled_diag.stage==3 && button_count!=oled_diag.displayed_value) service_display();
#endif
            continue;
        }
        last=milliseconds;
        ++oled_diag.heartbeat;
        service_display();
    }
#else
    R(0xE000E014u)=7999; R(0xE000E018u)=0; R(0xE000E010u)=5;
    wait_ms(100);
    service_display();
    for(;;) {
        wait_ms(500); ++oled_diag.heartbeat;
        R(0x40011010u)=(oled_diag.heartbeat&1)?(1u<<29):(1u<<13);
        service_display();
    }
#endif
}
