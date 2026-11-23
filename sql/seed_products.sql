USE home_hub;

INSERT INTO products (id,name,category,icon,watt,spec,description,price,strike_price,stock,sort_order) VALUES
('rice-cooker', 'Rice Cooker Digital Low Carbo', 'Dapur', 'i-rice', 400, '400 W · 1.8 L', 'Rice cooker anti lengket dengan teknologi pengurang kadar gula pada nasi, cocok untuk gaya hidup sehat.', 389000, 450000, 12, 0),
('air-fryer', 'Air Fryer Eco Fry 4.5L', 'Dapur', 'i-airfryer', 650, '650 W · 4.5 L', 'Menggoreng renyah tanpa minyak dengan sirkulasi udara 360°, hemat daya untuk keluarga.', 549000, 699000, 5, 1),
('blender', 'Blender Serbaguna 1.5L', 'Dapur', 'i-blender', 250, '250 W · 1.5 L', 'Pisau baja tahan karat 6 mata. Mampu menghaluskan bumbu, membuat jus, dan menghancurkan es batu.', 275000, NULL, 8, 2),
('induction', 'Kompor Induksi Smart Touch', 'Dapur', 'i-induction', 600, '600 W · 1 Tungku', 'Memasak lebih cepat dan aman tanpa api langsung, dilengkapi timer otomatis dan 8 tingkat daya.', 450000, 520000, 2, 3),
('microwave', 'Microwave Oven & Grill 20L', 'Dapur', 'i-microwave', 800, '800 W · 20 L', 'Pemanas dan pemanggang praktis dengan fitur defrost cepat untuk mencairkan daging beku.', 899000, 1100000, 6, 4),
('dispenser', 'Dispenser Galon Bawah Hemat Daya', 'Dapur', 'i-dispenser', 350, '350 W · 3 Kran', 'Mudah ganti galon tanpa angkat berat. Pilihan suhu air panas, normal, dan dingin dengan kunci anak.', 1150000, NULL, 4, 5),
('fan', 'Kipas Angin Stand Fan 16"', 'Pendingin', 'i-fan', 45, '45 W · 16 Inci', 'Motor tembaga murni dengan hembusan angin sejuk, senyap, dan osilasi jangkauan luas.', 230000, 280000, 15, 6),
('ac', 'AC Split Inverter 1/2 PK', 'Pendingin', 'i-ac', 340, '340 W · 0.5 PK', 'Pendinginan cepat dan stabil, ramah lingkungan serta super hemat listrik saat suhu ruangan tercapai.', 3299000, 3600000, 7, 7),
('fridge', 'Kulkas 2 Pintu Inverter No-Frost', 'Pendingin', 'i-fridge', 90, '90 W · 210 L', 'Kapasitas lega tanpa bunga es. Deodorizer aktif menjaga kesegaran buah dan sayur tanpa bau campur.', 2850000, 3200000, 4, 8),
('washer', 'Mesin Cuci Front Loading 8 kg', 'Kebersihan', 'i-washer', 350, '350 W · 8 kg', 'Tabung stainless steril dengan teknologi putaran lembut, hemat air dan deterjen.', 3750000, 4200000, 3, 9),
('vacuum', 'Cordless Handheld Vacuum Cleaner', 'Kebersihan', 'i-vacuum', 150, '150 W · 0.8 L', 'Penyedot debu nirkabel berdaya hisap tinggi dengan filter HEPA berlapis yang dapat dicuci.', 620000, 750000, 9, 10),
('iron', 'Setrika Uap Otomatis Anti Lengket', 'Pakaian', 'i-iron', 400, '400 W · 200 ml', 'Tapak keramik anti gores dengan semprotan uap merata, membuat pakaian kusut rapi seketika.', 195000, 240000, 18, 11)
ON DUPLICATE KEY UPDATE name=VALUES(name), category=VALUES(category), icon=VALUES(icon), watt=VALUES(watt), spec=VALUES(spec), description=VALUES(description), price=VALUES(price), strike_price=VALUES(strike_price), stock=VALUES(stock), sort_order=VALUES(sort_order);
