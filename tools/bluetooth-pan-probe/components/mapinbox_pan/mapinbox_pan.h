#pragma once

#include <stdbool.h>
#include <stdint.h>

#include "esp_err.h"

typedef bool (*mapinbox_pan_command_fn)(const char *);
void mapinbox_pan_start(bool diagnostic, mapinbox_pan_command_fn extra_command);
uint32_t mapinbox_pan_gateway(void);
uint32_t mapinbox_pan_address(void);
int mapinbox_pan_bond_count(void);
esp_err_t mapinbox_pan_mdns_enable(void);
void mapinbox_pan_mdns_report(void);
