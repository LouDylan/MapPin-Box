#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "esp_err.h"

esp_err_t mapinbox_setup_start(void);
void mapinbox_setup_stop(void);
bool mapinbox_setup_command(const char *command);
esp_err_t mapinbox_setup_join(const uint8_t *bytes, size_t len);
void mapinbox_setup_status(char *reply, size_t capacity);
uint32_t mapinbox_setup_address(void);
uint32_t mapinbox_setup_sta_address(void);
int mapinbox_setup_ifindex(uint32_t address);
esp_err_t mapinbox_location_mdns_enable(uint32_t address);
void mapinbox_location_mdns_report(uint32_t address);
