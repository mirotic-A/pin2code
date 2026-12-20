#include "soft_i2c.h"

/* 延用教学板 8 MHz 时钟下的延时和拉伸等待上限，实际速率需实测。 */
static void delay(void) {
    volatile uint32_t n;
    for (n = 0; n < 30; ++n) {}
}

static void line(const SoftI2cBus *bus, uint8_t pin, int release) {
    bus->line(pin, release);
    delay();
}

static I2cStatus clock_high(const SoftI2cBus *bus) {
    uint32_t n;
    line(bus, I2C_SCL, 1);
    for (n = 0; n < 1000; ++n) {
        if (bus->read() & I2C_SCL) {
            delay();
            return I2C_OK;
        }
    }
    return I2C_TIMEOUT;
}

static I2cStatus stop(const SoftI2cBus *bus) {
    I2cStatus status;
    line(bus, I2C_SCL, 0);
    line(bus, I2C_SDA, 0);
    status = clock_high(bus);
    line(bus, I2C_SDA, 1);
    if (status != I2C_OK) return status;
    return (bus->read() & I2C_SDA) ? I2C_OK : I2C_BUSY;
}

I2cStatus SoftI2c_Clear(const SoftI2cBus *bus, uint8_t *idle) {
    uint32_t i;
    I2cStatus status;
    if (!bus || !bus->line || !bus->read || !idle) return I2C_INVALID;
    line(bus, I2C_SDA, 1);
    status = clock_high(bus);
    *idle = bus->read();
    if (status != I2C_OK) return status;
    if (*idle == I2C_SCL) {
        /* 从设备可能仍在发送上一次的数据，最多给九个时钟，再发停止条件。 */
        for (i = 0; i < 9 && !(bus->read() & I2C_SDA); ++i) {
            line(bus, I2C_SCL, 0);
            status = clock_high(bus);
            if (status != I2C_OK) break;
        }
        if (status == I2C_OK) status = stop(bus);
        *idle = bus->read();
    }
    if (status != I2C_OK) return status;
    return *idle == (I2C_SCL | I2C_SDA) ? I2C_OK : I2C_BUSY;
}

static I2cStatus byte_out(const SoftI2cBus *bus, uint8_t value) {
    uint32_t i;
    int ack;
    for (i = 0; i < 8; ++i) {
        line(bus, I2C_SDA, (value & 0x80u) != 0);
        value <<= 1;
        if (clock_high(bus) != I2C_OK) return I2C_TIMEOUT;
        line(bus, I2C_SCL, 0);
    }
    line(bus, I2C_SDA, 1);
    if (clock_high(bus) != I2C_OK) return I2C_TIMEOUT;
    ack = !(bus->read() & I2C_SDA);
    line(bus, I2C_SCL, 0);
    return ack ? I2C_OK : I2C_NACK;
}

static I2cStatus transfer(const SoftI2cBus *bus, uint8_t address7, uint8_t control,
                          const uint8_t *bytes, uint32_t length) {
    uint32_t i;
    I2cStatus status, end;
    if (!bus || !bus->line || !bus->read || address7 < 8 || address7 >= 0x78)
        return I2C_INVALID;
    line(bus, I2C_SDA, 1);
    if (clock_high(bus) != I2C_OK) return I2C_TIMEOUT;
    if (!(bus->read() & I2C_SDA)) return I2C_BUSY;
    line(bus, I2C_SDA, 0);
    line(bus, I2C_SCL, 0);
    status = byte_out(bus, (uint8_t)(address7 << 1));
    if (status == I2C_OK && length) status = byte_out(bus, control);
    for (i = 0; status == I2C_OK && i < length; ++i) status = byte_out(bus, bytes[i]);
    end = stop(bus);
    return end == I2C_OK ? status : end;
}

I2cStatus SoftI2c_Probe(const SoftI2cBus *bus, uint8_t address7) {
    return transfer(bus, address7, 0, 0, 0);
}

I2cStatus SoftI2c_Write(const SoftI2cBus *bus, uint8_t address7, uint8_t control,
                       const uint8_t *bytes, uint32_t length) {
    if (!bytes || !length) return I2C_INVALID;
    return transfer(bus, address7, control, bytes, length);
}
