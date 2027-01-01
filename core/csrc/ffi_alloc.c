#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

uint8_t *bh_internal_dup_bytes(const uint8_t *src, size_t len) {
    if (len == SIZE_MAX) {
        return NULL;
    }
    uint8_t *buf = (uint8_t *)malloc(len + 1);
    if (buf == NULL) {
        return NULL;
    }
    if (len > 0) {
        if (src == NULL) {
            free(buf);
            return NULL;
        }
        memcpy(buf, src, len);
    }
    buf[len] = 0;
    return buf;
}

void bh_internal_free(uint8_t *ptr) {
    free(ptr);
}
