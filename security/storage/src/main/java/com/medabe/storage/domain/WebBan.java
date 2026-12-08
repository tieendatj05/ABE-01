package com.medabe.storage.domain;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;

/** IP bi khoa, luu xuong CSDL de khoi dong lai may chu khong lam mat lenh khoa va muc tai pham. */
@Entity
@Table(name = "web_bans")
public class WebBan {
    @Id public String ip;
    public String rule;
    public Instant sinceAt;
    public Instant untilAt;
    public int banTimes;
}
