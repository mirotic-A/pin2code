#ifndef PIN2CODE_SOFT_I2C_H
#define PIN2CODE_SOFT_I2C_H

#include <stdint.h>

/* 单主机、开漏、仅写。线路置 1 表示释放，由外部上拉。 */
enum { I2C_SCL = 1, I2C_SDA = 2 };
typedef struct {
    void (*line)(uint8_t pin, int release);
    uint8_t (*read)(void);  /* 位 0 为时钟，位 1 为数据 */
} SoftI2cBus;

typedef enum { I2C_OK, I2C_BUSY, I2C_TIMEOUT, I2C_NACK, I2C_INVALID } I2cStatus;

I2cStatus SoftI2c_Clear(const SoftI2cBus *bus, uint8_t *idle);
I2cStatus SoftI2c_Probe(const SoftI2cBus *bus, uint8_t address7);
I2cStatus SoftI2c_Write(const SoftI2cBus *bus, uint8_t address7, uint8_t control,
                       const uint8_t *bytes, uint32_t length);

#endif
